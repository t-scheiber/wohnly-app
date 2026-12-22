/**
 * Receipt scanner — orchestrates image capture + OCR + parsing.
 *
 * Uses on-device OCR:
 * - iOS: Apple Vision via expo-text-extractor
 * - Android: Google ML Kit via expo-text-extractor
 * - Web: Tesseract.js (optional, not included by default)
 *
 * Required dependencies (install with `npx expo install`):
 * - expo-image-picker
 * - expo-text-extractor
 */

import { Platform, Linking } from "react-native";
import { Alert } from "@/lib/utils/alert";
import i18n from "@/i18n";
import { parseReceipt, type ParsedReceipt } from "./receipt-parser";

// Dynamic imports to handle missing packages gracefully
let ImagePicker: typeof import("expo-image-picker") | null = null;
let TextExtractor: { extractText: (uri: string) => Promise<string> } | null = null;

try {
  ImagePicker = require("expo-image-picker");
} catch {
  // expo-image-picker not installed
}

try {
  TextExtractor = require("expo-text-extractor");
} catch {
  // expo-text-extractor not installed — OCR will not be available
}

export interface ScanResult {
  receipt: ParsedReceipt;
  rawText: string;
  imageUri: string;
}

/**
 * Check if OCR scanning is available on this platform.
 */
export function isScanAvailable(): boolean {
  if (Platform.OS === "web") return false; // Web OCR not included by default
  return ImagePicker !== null && TextExtractor !== null;
}

/**
 * Launch the camera to capture a receipt photo.
 */
async function capturePhoto(): Promise<string | null> {
  if (!ImagePicker) {
    Alert.alert(i18n.t("common.error"), i18n.t("expenses.pickerUnavailable", "Photos can't be opened on this device."));
    return null;
  }

  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    Alert.alert(
      i18n.t("expenses.cameraOffTitle", "Camera access is off"),
      i18n.t("expenses.cameraOffBody", "To scan a receipt, allow camera access in Settings. You can also pick a photo or type the expense in."),
      [
        { text: i18n.t("common.cancel"), style: "cancel" },
        { text: i18n.t("settings.openSystemSettings", "Open Settings"), onPress: () => void Linking.openSettings() },
      ],
    );
    return null;
  }

  const result = await ImagePicker.launchCameraAsync({
    quality: 0.8,
    allowsEditing: false,
  });

  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0].uri;
}

/**
 * Pick a photo from the gallery.
 */
async function pickPhoto(): Promise<string | null> {
  if (!ImagePicker) {
    Alert.alert(i18n.t("common.error"), i18n.t("expenses.pickerUnavailable", "Photos can't be opened on this device."));
    return null;
  }

  // iOS and Android 13+ open the system photo picker, which needs no
  // library permission. Only older Android asks.
  if (Platform.OS === "android") {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(
        i18n.t("expenses.photosOffTitle", "Photo access is off"),
        i18n.t("expenses.photosOffBody", "Allow photo access in Settings, or take a new photo instead."),
      );
      return null;
    }
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
  });

  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0].uri;
}

/**
 * Run OCR on an image URI and return extracted text.
 */
async function runOCR(imageUri: string): Promise<string> {
  if (!TextExtractor) {
    throw new Error("OCR is not available. Install expo-text-extractor.");
  }

  const text = await TextExtractor.extractText(imageUri);
  return text;
}

/**
 * Scan a receipt: capture/pick photo → OCR → parse.
 * Returns null if the user cancels.
 */
export async function scanReceipt(source: "camera" | "gallery"): Promise<ScanResult | null> {
  const imageUri = source === "camera" ? await capturePhoto() : await pickPhoto();
  if (!imageUri) return null;

  try {
    const rawText = await runOCR(imageUri);
    const receipt = parseReceipt(rawText);

    return { receipt, rawText, imageUri };
  } catch (err) {
    Alert.alert(
      i18n.t("expenses.scanFailedTitle", "Scan failed"),
      i18n.t("expenses.scanFailedBody", "Could not read text from the image. Try a clearer photo in good light.")
    );
    return null;
  }
}
