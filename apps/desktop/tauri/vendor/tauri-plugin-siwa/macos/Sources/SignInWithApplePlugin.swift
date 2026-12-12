import AppKit
import AuthenticationServices
import Foundation
import SwiftRs

// MARK: - Codable Types

private struct AuthRequest: Codable {
  let scope: [String]
  let nonce: String?
  let state: String?
}

private struct AuthResponse: Codable {
  let userIdentifier: String?
  let givenName: String?
  let familyName: String?
  let email: String?
  let authorizationCode: String
  let identityToken: String?
  let state: String?
}

private struct AuthResult: Codable {
  let success: Bool
  let response: AuthResponse?
  let error: String?
}

// MARK: - Authorization Controller

@available(macOS 10.15, *)
private class SignInWithAppleController: NSObject,
  ASAuthorizationControllerDelegate,
  ASAuthorizationControllerPresentationContextProviding
{
  private let semaphore = DispatchSemaphore(value: 0)
  private var response: AuthResponse?
  private var errorMessage: String?

  func authorize(request: AuthRequest) -> AuthResult {
    let provider = ASAuthorizationAppleIDProvider()
    let appleRequest = provider.createRequest()

    if let nonce = request.nonce { appleRequest.nonce = nonce }
    if let state = request.state { appleRequest.state = state }

    appleRequest.requestedScopes = request.scope.compactMap {
      switch $0 {
      case "email": return .email
      case "fullName": return .fullName
      default:
        NSLog("[tauri-plugin-siwa] Unsupported scope: \($0)")
        return nil
      }
    }

    let controller = ASAuthorizationController(authorizationRequests: [appleRequest])
    controller.delegate = self
    controller.presentationContextProvider = self

    // performRequests must run on the main thread
    DispatchQueue.main.async {
      controller.performRequests()
    }

    semaphore.wait()

    if let response = response {
      return AuthResult(success: true, response: response, error: nil)
    } else {
      return AuthResult(success: false, response: nil, error: errorMessage ?? "Unknown error")
    }
  }

  // MARK: - ASAuthorizationControllerPresentationContextProviding

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    return NSApplication.shared.keyWindow
      ?? NSApplication.shared.windows.first
      ?? NSWindow()
  }

  // MARK: - ASAuthorizationControllerDelegate

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithAuthorization authorization: ASAuthorization
  ) {
    guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential else {
      errorMessage = "Returned credential is not of type ASAuthorizationAppleIDCredential"
      semaphore.signal()
      return
    }

    guard let codeData = credential.authorizationCode,
      let authorizationCode = String(data: codeData, encoding: .utf8)
    else {
      errorMessage = "Failed to decode authorization code"
      semaphore.signal()
      return
    }

    response = AuthResponse(
      userIdentifier: credential.user.isEmpty ? nil : credential.user,
      givenName: credential.fullName?.givenName,
      familyName: credential.fullName?.familyName,
      email: credential.email,
      authorizationCode: authorizationCode,
      identityToken: credential.identityToken.flatMap { String(data: $0, encoding: .utf8) },
      state: credential.state
    )
    semaphore.signal()
  }

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithError error: Error
  ) {
    errorMessage = error.localizedDescription
    semaphore.signal()
  }
}

// MARK: - C-Compatible Export

@_cdecl("plugin_siwa_macos")
func signInWithApple(requestJsonPtr: SRString) -> SRString {
  guard #available(macOS 10.15, *) else {
    let result = AuthResult(
      success: false, response: nil, error: "Sign In With Apple requires macOS 10.15 or later")
    let json = encodeResult(result)
    return SRString(json)
  }

  let requestJson = requestJsonPtr.toString()

  guard let requestData = requestJson.data(using: .utf8),
    let request = try? JSONDecoder().decode(AuthRequest.self, from: requestData)
  else {
    let result = AuthResult(success: false, response: nil, error: "Invalid request JSON")
    let json = encodeResult(result)
    return SRString(json)
  }

  let controller = SignInWithAppleController()
  let result = controller.authorize(request: request)
  return SRString(encodeResult(result))
}

private func encodeResult(_ result: AuthResult) -> String {
  guard let data = try? JSONEncoder().encode(result),
    let json = String(data: data, encoding: .utf8)
  else {
    return #"{"success":false,"response":null,"error":"JSON encoding failed"}"#
  }
  return json
}
