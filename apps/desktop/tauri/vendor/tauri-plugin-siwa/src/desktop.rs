use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Runtime};

use crate::models::*;

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> crate::Result<SignInWithApple<R>> {
    Ok(SignInWithApple(app.clone()))
}

/// Access to the sign-in-with-apple APIs.
pub struct SignInWithApple<R: Runtime>(AppHandle<R>);

impl<R: Runtime> SignInWithApple<R> {
    pub fn get_apple_id_credential(
        &self,
        payload: AppleIDAuthorizationRequest,
    ) -> crate::Result<AppleIDAuthorizationResponse> {
        #[cfg(target_os = "macos")]
        {
            macos::get_apple_id_credential(payload)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = payload;
            Err(crate::Error::UnsupportedPlatformError)
        }
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use serde::Deserialize;
    use swift_rs::{swift, SRString};

    use crate::models::*;
    use crate::Error;

    swift!(fn plugin_siwa_macos(request_json: &SRString) -> SRString);

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct AuthResult {
        success: bool,
        response: Option<AppleIDAuthorizationResponse>,
        error: Option<String>,
    }

    pub fn get_apple_id_credential(
        payload: AppleIDAuthorizationRequest,
    ) -> crate::Result<AppleIDAuthorizationResponse> {
        let request_json =
            serde_json::to_string(&payload).map_err(|e| Error::MacOS(e.to_string()))?;

        let result_sr =
            unsafe { plugin_siwa_macos(&SRString::from(request_json.as_str())) };

        let result: AuthResult =
            serde_json::from_str(result_sr.as_str()).map_err(|e| Error::MacOS(e.to_string()))?;

        if result.success {
            result
                .response
                .ok_or_else(|| Error::MacOS("No response data".to_string()))
        } else {
            Err(Error::MacOS(
                result.error.unwrap_or_else(|| "Unknown error".to_string()),
            ))
        }
    }
}
