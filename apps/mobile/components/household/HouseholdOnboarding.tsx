import { WaitingScreen } from "@/components/access/WaitingScreen";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { api, apiPost } from "@/lib/api/client";
import {
    createHouseholdWithE2EE,
    ensureDeviceKeyMaterial,
    fetchAndCacheHouseholdKey,
    requestDeviceEnrollment,
} from "@/lib/crypto/e2ee-setup";
import Clipboard from "@react-native-clipboard/clipboard";
import { useQueryClient } from "@tanstack/react-query";
import {
    ArrowLeft,
    Check,
    Copy,
    Home,
    Link,
    UserPlus,
    Users,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Share, Text, View } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Input } from "../ui/Input";
import { KeyboardAwareScrollView } from "../ui/KeyboardAware";
import { useResponsiveLayout } from "@/lib/hooks/useResponsiveLayout";
import { saveDeviceKeys } from "@/lib/crypto/device-storage";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { extractJoinCode } from "@/lib/household/joinCode";
import { takePendingJoinCode } from "@/lib/household/pendingJoinCode";

// On iPad the cards and full-width buttons stretched to 700pt or more. A
// 560pt column keeps the onboarding steps at phone-like proportions.
const ONBOARDING_COLUMN = { width: "100%", maxWidth: 560, alignSelf: "center" } as const;

type Step = "choose" | "create" | "join" | "success" | "detected" | "waiting";

type PendingRequest = { requestId: string; verificationCode: string };

function getDeviceDisplayName(): string {
  if (Platform.OS === "web" && typeof navigator !== "undefined") {
    const ua = navigator.userAgent;
    if (ua.includes("Macintosh")) return "macOS";
    if (ua.includes("Windows")) return "Windows";
    if (ua.includes("Linux")) return "Linux";
    return "Web";
  }
  if (Platform.OS === "ios") return Platform.isPad ? "iPad" : "iPhone";
  if (Platform.OS === "android") return "Android";
  return Platform.OS;
}

interface HouseholdOnboardingProps {
  userName?: string;
  /** Called when the invite-code step opens, so the parent keeps showing it. */
  onCreated?: () => void;
  /** Called when the user leaves the invite-code step. */
  onFinished?: () => void;
  /** Invite code from a join link: opens the join step with it filled in. */
  initialJoinCode?: string;
}

export function HouseholdOnboarding({ userName, onCreated, onFinished, initialJoinCode }: HouseholdOnboardingProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { isSmallPhone, screenPadding, titleFontSize } = useResponsiveLayout();

  const [step, setStep] = useState<Step>(initialJoinCode ? "join" : "choose");
  const [householdName, setHouseholdName] = useState("");
  const [inviteCode, setInviteCode] = useState(initialJoinCode ?? "");
  const [loading, setLoading] = useState(false);
  const [createdCode, setCreatedCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [detectedHousehold, setDetectedHousehold] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [pending, setPending] = useState<PendingRequest | null>(null);

  // Check if user is already in a household but hasn't linked this device
  useEffect(() => {
    (async () => {
      try {
        const data = await api<{
          members: { householdId: string }[];
          household?: { id: string; name: string };
        }>("/api/members/list");
        if (data.members.length > 0 && data.household) {
          setDetectedHousehold(data.household);
          setStep("detected");
        }
      } catch {
        // Not in a household yet, stay on "choose"
      }
    })();
  }, []);

  // A join link opened before sign-in leaves its code behind. Open the join
  // step with it, unless the user already moved on.
  useEffect(() => {
    if (initialJoinCode) return;
    let cancelled = false;
    void takePendingJoinCode().then((code) => {
      if (cancelled || !code) return;
      setInviteCode((prev) => prev || code);
      setStep((prev) => (prev === "choose" ? "join" : prev));
    });
    return () => {
      cancelled = true;
    };
  }, [initialJoinCode]);

  // Lists asked for before there was a household have failed and would stay
  // empty until the next app start, which also hid the introduction card.
  const refreshEverything = () => void queryClient.invalidateQueries();

  const showError = (title: string, message: string) => Alert.alert(title, message);

  const handleCreate = async () => {
    if (!householdName.trim()) return;
    setLoading(true);
    try {
      const res = await createHouseholdWithE2EE(householdName.trim());
      setCreatedCode(res.household.inviteCode);
      // A server event refreshes the household right after creation. Tell the
      // parent first, so it doesn't swap to the dashboard before the invite
      // code has been shown.
      onCreated?.();
      setStep("success");
    } catch (err: unknown) {
      showError(
        t("common.error"),
        (err as { code?: string } | null)?.code === "in_another_household"
          ? t("household.inAnotherHousehold")
          : err instanceof Error ? err.message : t("household.createFailed", "Failed to create household"),
      );
    } finally {
      setLoading(false);
    }
  };

  const joinErrorMessage = (err: unknown): string => {
    const status = (err as { status?: number } | null)?.status;
    if (status === 404) {
      return t("household.joinCodeNotFound", "We couldn't find that invite code. Check it and try again.");
    }
    if (status === 410) {
      return t("household.joinCodeExpired", "This invite has expired or was cancelled. Ask for a new one.");
    }
    if ((err as { code?: string } | null)?.code === "in_another_household") {
      return t("household.inAnotherHousehold");
    }
    if (status === 409) {
      return t("household.joinAlreadyMember", "You're already in this household.");
    }
    return err instanceof Error ? err.message : t("household.joinFailed", "Failed to join household");
  };

  const handleJoin = async () => {
    if (!inviteCode.trim()) return;
    // Accept a pasted link or the whole share message, not only the code.
    const code = extractJoinCode(inviteCode);
    if (!code) {
      showError(
        t("common.error"),
        t("household.joinCodeInvalid", "That doesn't look like an invite code. Paste the code or the whole invite link."),
      );
      return;
    }
    if (code !== inviteCode) setInviteCode(code);
    setLoading(true);
    try {
      const material = await ensureDeviceKeyMaterial();
      const deviceName = getDeviceDisplayName();

      const res = await apiPost<
        | {
            joined: true;
            membershipId: string;
            deviceId: string;
            householdId: string;
            householdName: string;
          }
        | {
            pending: true;
            requestId: string;
            verificationCode: string;
            expiresAt: string;
          }
      >("/api/households/join", {
        code,
        requesterDevicePublicKey: material.publicKey,
        requesterDeviceFingerprint: material.fingerprint,
        requesterDeviceName: deviceName,
      });

      if ("pending" in res) {
        setPending({
          requestId: res.requestId,
          verificationCode: res.verificationCode,
        });
        setStep("waiting");
        return;
      }

      // Email-matched path: membership + device are already on the server. The owner's
      // device will deliver an envelope via SSE; try to grab it now in case we're racing.
      await saveDeviceKeys(
        res.deviceId,
        material.publicKey,
        material.privateKey,
      );
      try {
        await fetchAndCacheHouseholdKey(res.householdId);
      } catch {}

      refreshEverything();
    } catch (err: unknown) {
      showError(t("common.error"), joinErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLinkDevice = async () => {
    if (!detectedHousehold) return;
    setLoading(true);
    try {
      // If we already hold an envelope at the current epoch, no AccessRequest needed.
      const alreadyHasKey = await fetchAndCacheHouseholdKey(
        detectedHousehold.id,
      );
      if (alreadyHasKey) {
        refreshEverything();
        return;
      }
      // Otherwise create a DEVICE_ENROLLMENT AccessRequest and wait for approval.
      const req = await requestDeviceEnrollment(detectedHousehold.id);
      setPending({ requestId: req.id, verificationCode: req.verificationCode });
      setStep("waiting");
    } catch (err: unknown) {
      showError(
        t("common.error"),
        err instanceof Error ? err.message : t("household.linkDeviceFailed", "Failed to link device"),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (Platform.OS === "web") {
      navigator.clipboard?.writeText(createdCode);
    } else {
      Clipboard.setString(createdCode);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: `${t("household.shareMessage", { defaultValue: "Join my household on Wohnly! Use code: {{code}}", code: createdCode })}\n\nhttps://wohnly.app/join?code=${createdCode}`,
      });
    } catch {}
  };

  const handleDone = () => {
    refreshEverything();
    onFinished?.();
  };

  // ── Step: Waiting for approval (join or device-enrollment) ──
  if (step === "waiting" && pending) {
    return (
      <WaitingScreen
        requestId={pending.requestId}
        verificationCode={pending.verificationCode}
        householdIdHint={detectedHousehold?.id}
        onContinue={() => {
          setPending(null);
          handleDone();
        }}
        onCancel={() => {
          setPending(null);
          setStep(detectedHousehold ? "detected" : "choose");
        }}
      />
    );
  }

  // ── Step: Detected Household (Second Device Flow) ──
  if (step === "detected" && detectedHousehold) {
    return (
      <KeyboardAwareScrollView
        iosKeyboardMode="resize"
        trackWebViewport={false}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          padding: screenPadding,
          ...ONBOARDING_COLUMN,
        }}
      >
        <View style={{ alignItems: "center", marginBottom: isSmallPhone ? 20 : 32 }}>
          <View
            style={{
              width: isSmallPhone ? 64 : 80,
              height: isSmallPhone ? 64 : 80,
              borderRadius: isSmallPhone ? 20 : 24,
              backgroundColor: colors.primary + "15",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 16,
            }}
          >
            <Link size={isSmallPhone ? 32 : 40} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            style={{
              fontSize: isSmallPhone ? 21 : 24,
              fontWeight: "bold",
              color: colors.text,
              textAlign: "center",
            }}
          >
            {t("household.detectedHousehold", { name: detectedHousehold.name })}
          </Text>
          <Text
            style={{
              fontSize: 16,
              color: colors.textSecondary,
              textAlign: "center",
              marginTop: 12,
              lineHeight: 22,
            }}
          >
            {t("household.linkDeviceDescription")}
          </Text>
        </View>

        <View style={{ gap: 12 }}>
          <Button onPress={handleLinkDevice} loading={loading}>
            {t("household.linkDevice")}
          </Button>
          <Button variant="ghost" onPress={() => setStep("choose")}>
            {t("common.back")}
          </Button>
        </View>
      </KeyboardAwareScrollView>
    );
  }

  // ── Step: Choose ──
  if (step === "choose") {
    return (
      <KeyboardAwareScrollView
        iosKeyboardMode="resize"
        trackWebViewport={false}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          padding: screenPadding,
          ...ONBOARDING_COLUMN,
        }}
      >
        <View style={{ alignItems: "center", marginBottom: isSmallPhone ? 20 : 32 }}>
          <View
            style={{
              width: isSmallPhone ? 64 : 80,
              height: isSmallPhone ? 64 : 80,
              borderRadius: isSmallPhone ? 20 : 24,
              backgroundColor: colors.primary + "15",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 16,
            }}
          >
            <Users size={isSmallPhone ? 32 : 40} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            style={{
              fontSize: isSmallPhone ? 22 : 26,
              fontWeight: "bold",
              color: colors.text,
              textAlign: "center",
            }}
          >
            {t("household.getStarted")}
          </Text>
          <Text
            style={{
              fontSize: 16,
              color: colors.textSecondary,
              textAlign: "center",
              marginTop: 8,
              lineHeight: 22,
            }}
          >
            {userName ? `${t("dashboard.welcome")}, ${userName}! ` : ""}
            {t("household.getStartedDescription")}
          </Text>
        </View>

        <View style={{ gap: 12 }}>
          <Card variant="elevated" style={{ padding: isSmallPhone ? 16 : 20 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: colors.primary + "15",
                  alignItems: "center",
                  justifyContent: "center",
                  marginRight: 12,
                }}
              >
                <Home size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 17,
                    fontWeight: "600",
                    color: colors.text,
                  }}
                >
                  {t("household.createNew")}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    color: colors.textSecondary,
                    marginTop: 2,
                  }}
                >
                  {t("household.createDescription")}
                </Text>
              </View>
            </View>
            <Button onPress={() => setStep("create")}>
              {t("household.create")}
            </Button>
          </Card>

          <Card variant="elevated" style={{ padding: isSmallPhone ? 16 : 20 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: "#3b82f6" + "15",
                  alignItems: "center",
                  justifyContent: "center",
                  marginRight: 12,
                }}
              >
                <UserPlus size={22} color="#3b82f6" />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 17,
                    fontWeight: "600",
                    color: colors.text,
                  }}
                >
                  {t("household.joinExisting")}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    color: colors.textSecondary,
                    marginTop: 2,
                  }}
                >
                  {t("household.joinDescription")}
                </Text>
              </View>
            </View>
            <Button variant="outline" onPress={() => setStep("join")}>
              {t("household.join")}
            </Button>
          </Card>
        </View>
      </KeyboardAwareScrollView>
    );
  }

  // ── Step: Create ──
  if (step === "create") {
    return (
      <KeyboardAwareScrollView
        iosKeyboardMode="resize"
        trackWebViewport={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: screenPadding, ...ONBOARDING_COLUMN }}
      >
        <View style={{ alignItems: "center", marginBottom: 24 }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 20,
              backgroundColor: colors.primary + "15",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 12,
            }}
          >
            <Home size={32} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            style={{ fontSize: 24, fontWeight: "bold", color: colors.text }}
          >
            {t("household.create")}
          </Text>
        </View>

        <Input
          label={t("household.name")}
          placeholder={t("household.namePlaceholder", "e.g., The Smith Family")}
          value={householdName}
          onChangeText={setHouseholdName}
          autoFocus
          autoCapitalize="words"
          returnKeyType="done"
          onSubmitEditing={() => householdName.trim() && !loading && handleCreate()}
        />

        <View style={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
          <Button
            variant="ghost"
            onPress={() => setStep("choose")}
            style={{ flex: 1 }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
            >
              <ArrowLeft size={16} color={colors.text} />
              <Text style={{ color: colors.text, fontWeight: "600" }}>
                {t("common.back")}
              </Text>
            </View>
          </Button>
          <Button
            onPress={handleCreate}
            loading={loading}
            disabled={!householdName.trim()}
            style={{ flex: 2 }}
          >
            {t("household.create")}
          </Button>
        </View>
      </KeyboardAwareScrollView>
    );
  }

  // ── Step: Join ──
  if (step === "join") {
    return (
      <KeyboardAwareScrollView
        iosKeyboardMode="resize"
        trackWebViewport={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: screenPadding, ...ONBOARDING_COLUMN }}
      >
        <View style={{ alignItems: "center", marginBottom: 24 }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 20,
              backgroundColor: "#3b82f6" + "15",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 12,
            }}
          >
            <UserPlus size={32} color="#3b82f6" />
          </View>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
            style={{ fontSize: 24, fontWeight: "bold", color: colors.text }}
          >
            {t("household.join")}
          </Text>
        </View>

        <Input
          label={t("household.inviteCode")}
          placeholder={t("household.inviteCodePlaceholder", "Enter the invite code")}
          value={inviteCode}
          onChangeText={setInviteCode}
          autoFocus
          autoCapitalize="none"
          // Invite codes are random strings: suggestions only corrupt them.
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          returnKeyType="join"
          onSubmitEditing={() => inviteCode.trim() && handleJoin()}
        />

        <View style={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
          <Button
            variant="ghost"
            onPress={() => setStep("choose")}
            style={{ flex: 1 }}
          >
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
            >
              <ArrowLeft size={16} color={colors.text} />
              <Text style={{ color: colors.text, fontWeight: "600" }}>
                {t("common.back")}
              </Text>
            </View>
          </Button>
          <Button
            onPress={handleJoin}
            loading={loading}
            disabled={!inviteCode.trim()}
            style={{ flex: 2 }}
          >
            {t("household.join")}
          </Button>
        </View>
      </KeyboardAwareScrollView>
    );
  }

  // ── Step: Success ──
  return (
    <KeyboardAwareScrollView
        iosKeyboardMode="resize"
      trackWebViewport={false}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        padding: screenPadding,
        ...ONBOARDING_COLUMN,
        alignItems: "center",
      }}
    >
      <View
        style={{
          width: isSmallPhone ? 64 : 80,
          height: isSmallPhone ? 64 : 80,
          borderRadius: isSmallPhone ? 32 : 40,
          backgroundColor: colors.success + "20",
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 20,
        }}
      >
        <Check size={isSmallPhone ? 32 : 40} color={colors.success} />
      </View>

      <Text
        accessibilityRole="header"
        style={{
          fontSize: isSmallPhone ? titleFontSize : 26,
          fontWeight: "bold",
          color: colors.text,
          marginBottom: 8,
        }}
      >
        {t("household.created")}
      </Text>
      <Text
        style={{
          fontSize: 16,
          color: colors.textSecondary,
          textAlign: "center",
          marginBottom: 24,
          lineHeight: 22,
        }}
      >
        {t("household.shareCode")}
      </Text>

      {/* Invite code display */}
      <View
        style={{
          backgroundColor: colors.muted,
          borderRadius: 16,
          padding: isSmallPhone ? 16 : 20,
          width: "100%",
          alignItems: "center",
          marginBottom: 24,
          borderWidth: 2,
          borderColor: colors.primary + "30",
          borderStyle: "dashed",
        }}
      >
        {/* The 25-character code wrapped with one stray letter on its own
            line at 28pt. Sharing the link is the main path, so the code is
            smaller, centered and selectable for copying by hand. */}
        <Text
          // The code is one word, so it shrinks instead of breaking. The web can't shrink text.
          numberOfLines={Platform.OS === "web" ? undefined : 1}
          adjustsFontSizeToFit
          selectable
          maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
          style={{
            fontSize: isSmallPhone ? 18 : 20,
            fontWeight: "bold",
            color: colors.primary,
            letterSpacing: 1,
            textAlign: "center",
            fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
          }}
        >
          {createdCode}
        </Text>
      </View>

      <View style={{ width: "100%", gap: 10 }}>
        <Button onPress={handleShare}>
          <Text
            style={{
              color: colors.primaryForeground,
              fontWeight: "600",
              fontSize: 16,
            }}
          >
            {t("household.shareInviteLink", "Share Invite Link")}
          </Text>
        </Button>

        <Button variant="outline" onPress={handleCopy}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {copied ? (
              <Check size={18} color={colors.success} />
            ) : (
              <Copy size={18} color={colors.text} />
            )}
            <Text
              style={{
                color: copied ? colors.success : colors.text,
                fontWeight: "600",
                fontSize: 16,
              }}
            >
              {copied ? t("household.copied", "Copied!") : t("household.copyCode", "Copy Code")}
            </Text>
          </View>
        </Button>

        <Button variant="ghost" onPress={handleDone} style={{ marginTop: 8 }}>
          {t("household.continueToDashboard")}
        </Button>
      </View>
    </KeyboardAwareScrollView>
  );
}
