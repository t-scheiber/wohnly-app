import { useState } from "react";
import { View, Text, TouchableOpacity, Image, Platform, TextInput } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { useExpenseAttachments, useAddAttachment, useDeleteAttachment } from "@/lib/api/queries";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { Camera, FileText, Trash2, Plus } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";

interface ExpenseAttachmentsProps {
  expenseId: string;
}

export function ExpenseAttachments({ expenseId }: ExpenseAttachmentsProps) {
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const { t } = useTranslation();

  const { data } = useExpenseAttachments(expenseId);
  const addAttachment = useAddAttachment();
  const deleteAttachment = useDeleteAttachment();
  const [noteText, setNoteText] = useState("");
  const [showNoteInput, setShowNoteInput] = useState(false);

  const attachments = data?.attachments ?? [];
  const photos = attachments.filter((a) => a.type === "photo");
  const notes = attachments.filter((a) => a.type === "note");

  const handlePickPhoto = async () => {
    try {
      // iOS opens the system photo picker, which needs no library permission.
      const permission = Platform.OS === "ios"
        ? { granted: true }
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t("common.permissionNeeded", "Permission needed"), t("expenses.attachments.photoPermission", "Please allow access to your photos."));
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.7,
        base64: true,
      });

      if (result.canceled || !result.assets[0]?.base64) return;

      const asset = result.assets[0];

      // Compress to max 1024px wide
      const manipulated = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: Math.min(asset.width ?? 1024, 1024) } }],
        { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );

      if (!manipulated.base64) return;

      addAttachment.mutate({
        expenseId,
        type: "photo",
        content: manipulated.base64,
        mimeType: "image/jpeg",
        fileName: `receipt-${Date.now()}.jpg`,
      });
    } catch (err) {
      Alert.alert(t("common.errorTitle", "Error"), t("expenses.attachments.pickPhotoFailed", "Failed to pick photo"));
    }
  };

  const handleTakePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t("common.permissionNeeded", "Permission needed"), t("expenses.attachments.cameraPermission", "Please allow camera access."));
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        quality: 0.7,
        base64: true,
      });

      if (result.canceled || !result.assets[0]?.base64) return;

      const asset = result.assets[0];

      const manipulated = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: Math.min(asset.width ?? 1024, 1024) } }],
        { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );

      if (!manipulated.base64) return;

      addAttachment.mutate({
        expenseId,
        type: "photo",
        content: manipulated.base64,
        mimeType: "image/jpeg",
        fileName: `receipt-${Date.now()}.jpg`,
      });
    } catch (err) {
      Alert.alert(t("common.errorTitle", "Error"), t("expenses.attachments.takePhotoFailed", "Failed to take photo"));
    }
  };

  const handleAddNote = () => {
    if (!noteText.trim()) return;
    addAttachment.mutate({
      expenseId,
      type: "note",
      content: noteText.trim(),
    }, {
      onSuccess: () => {
        setNoteText("");
        setShowNoteInput(false);
      },
    });
  };

  const handleDelete = (attachmentId: string) => {
    Alert.alert(t("expenses.attachments.deleteConfirmTitle", "Delete attachment?"), t("common.cannotUndo", "This cannot be undone."), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: () => deleteAttachment.mutate({ expenseId, attachmentId }),
      },
    ]);
  };

  return (
    <View style={{ gap: 12 }}>
      {/* Action buttons */}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {Platform.OS !== "web" && (
          <TouchableOpacity
            onPress={handleTakePhoto}
            accessibilityRole="button"
            accessibilityLabel={t("expenses.attachments.takePhoto", "Take photo")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              backgroundColor: colors.muted,
              paddingVertical: 8,
              paddingHorizontal: 12,
              borderRadius: 8,
            }}
          >
            <Camera size={16} color={colors.textSecondary} />
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontWeight: "600" }}>
              {t("expenses.attachments.camera", "Camera")}
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={handlePickPhoto}
          accessibilityRole="button"
          accessibilityLabel={t("expenses.attachments.addPhoto", "Add photo")}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: colors.muted,
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: 8,
          }}
        >
          <Plus size={16} color={colors.textSecondary} />
          <Text style={{ fontSize: 13, color: colors.textSecondary, fontWeight: "600" }}>
            {t("expenses.attachments.photo", "Photo")}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setShowNoteInput(!showNoteInput)}
          accessibilityRole="button"
          accessibilityLabel={t("expenses.attachments.addNote", "Add note")}
          accessibilityState={{ expanded: showNoteInput }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: colors.muted,
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: 8,
          }}
        >
          <FileText size={16} color={colors.textSecondary} />
          <Text style={{ fontSize: 13, color: colors.textSecondary, fontWeight: "600" }}>
            {t("expenses.attachments.note", "Note")}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Note input */}
      {showNoteInput && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextInput
            value={noteText}
            onChangeText={setNoteText}
            accessibilityLabel={t("expenses.attachments.noteInput", "Note text")}
            placeholder={t("common.notePlaceholder", "Add a note...")}
            placeholderTextColor={colors.textSecondary}
            multiline
            style={{
              flex: 1,
              backgroundColor: colors.background,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 8,
              color: colors.text,
              fontSize: 14,
              minHeight: 40,
            }}
          />
          <TouchableOpacity
            onPress={handleAddNote}
            disabled={!noteText.trim()}
            accessibilityRole="button"
            accessibilityLabel={t("common.add")}
            style={{
              backgroundColor: noteText.trim() ? colors.primary : colors.muted,
              borderRadius: 8,
              paddingHorizontal: 14,
              justifyContent: "center",
            }}
          >
            <Text style={{ color: noteText.trim() ? colors.primaryForeground : colors.textSecondary, fontWeight: "600", fontSize: 13 }}>
              {t("common.add")}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Photos grid */}
      {photos.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {photos.map((photo, index) => (
            <TouchableOpacity
              key={photo.id}
              onLongPress={() => handleDelete(photo.id)}
              accessibilityRole="button"
              accessibilityLabel={`${t("expenses.attachments.receipt", "Receipt attachment")} ${index + 1}`}
              accessibilityHint={t("expenses.attachments.receiptHint", "Long press to delete")}
              style={{ position: "relative" }}
            >
              <Image
                source={{ uri: `data:${photo.mimeType || "image/jpeg"};base64,${photo.content}` }}
                accessibilityLabel={`${t("expenses.attachments.receipt", "Receipt attachment")} ${index + 1}`}
                style={{ width: 80, height: 80, borderRadius: 8 }}
              />
              <TouchableOpacity
                onPress={() => handleDelete(photo.id)}
                accessibilityRole="button"
                accessibilityLabel={`${t("expenses.attachments.deleteReceipt", "Delete receipt attachment")} ${index + 1}`}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                style={{
                  position: "absolute",
                  top: -6,
                  right: -6,
                  backgroundColor: colors.destructive,
                  borderRadius: 10,
                  width: 20,
                  height: 20,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Trash2 size={10} color="#fff" />
              </TouchableOpacity>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Notes list */}
      {notes.map((note) => (
        <View
          key={note.id}
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 8,
            backgroundColor: colors.muted,
            padding: 10,
            borderRadius: 8,
          }}
        >
          <FileText size={14} color={colors.textSecondary} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontSize: 13, color: colors.text, lineHeight: 18 }}>
            {note.content}
          </Text>
          <TouchableOpacity
            onPress={() => handleDelete(note.id)}
            accessibilityRole="button"
            accessibilityLabel={t("expenses.attachments.deleteNote", "Delete note")}
            hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
          >
            <Trash2 size={14} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}
