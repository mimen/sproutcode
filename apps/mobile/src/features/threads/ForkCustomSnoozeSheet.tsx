import { DatePicker, Host, HStack, Picker, Text, VStack } from "@expo/ui/swift-ui";
import {
  clipped,
  datePickerStyle,
  font,
  foregroundStyle,
  frame,
  labelsHidden,
  padding,
  pickerStyle,
  tag,
} from "@expo/ui/swift-ui/modifiers";
import {
  localSnoozeDate,
  localSnoozeTime,
  resolveCustomSnooze,
  type CustomSnoozeInput,
} from "@t3tools/client-runtime/state/thread-settled";
import { msg, useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { Sheet } from "../../components/ui/Sheet";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { ForkNaturalSnoozeInput, useForkNaturalSnooze } from "./ForkNaturalSnoozeInput";

const durationAmounts = Array.from({ length: 99 }, (_, index) => index + 1);
const modes = [
  { value: "date", label: msg("Date and time") },
  { value: "duration", label: msg("Duration") },
] as const;
const units = [
  { value: "minutes", label: msg("Minutes") },
  { value: "hours", label: msg("Hours") },
  { value: "days", label: msg("Days") },
] as const;

export function ForkCustomSnoozeSheet(props: {
  readonly onClose: () => void;
  readonly onSnooze: (snoozedUntil: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [mode, setMode] = useState<CustomSnoozeInput["mode"]>("date");
  const [date, setDate] = useState(() => new Date(Date.now() + 3_600_000));
  const [amount, setAmount] = useState(2);
  const [unit, setUnit] = useState<"minutes" | "hours" | "days">("hours");
  const [error, setError] = useState<string | null>(null);
  const natural = useForkNaturalSnooze(props.onSnooze, props.onClose, setError);
  const { themeVariables: colors, themeAppearance } = useAppearancePreferences();
  const updateDate = (value: Date) => {
    setDate(value);
    setError(null);
  };

  const submit = () => {
    if (natural.trySubmit()) return;
    const input: CustomSnoozeInput =
      mode === "date"
        ? { mode, date: localSnoozeDate(date), time: localSnoozeTime(date) }
        : { mode, amount: String(amount), unit };
    const snoozedUntil = resolveCustomSnooze(input, new Date());
    if (!snoozedUntil) {
      setError(
        mode === "date"
          ? gt`Choose a date and time in the future.`
          : gt`Enter a positive duration.`,
      );
      return;
    }
    props.onSnooze(snoozedUntil);
    props.onClose();
  };

  return (
    <Sheet
      title={gt`Custom snooze`}
      onClose={props.onClose}
      confirm={{
        label: gt({ context: "verb, confirm button" })`Snooze`,
        onPress: submit,
      }}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="px-4 pt-3">
          <ForkNaturalSnoozeInput {...natural.inputProps} onSubmit={submit} />
        </View>
        {natural.active ? null : (
          <Host
            matchContents={{ vertical: true }}
            colorScheme={themeAppearance}
            style={{ width: "100%" }}
          >
            <VStack
              spacing={16}
              modifiers={[padding({ all: 16 }), foregroundStyle(colors["--color-foreground"])]}
            >
              <Picker
                label={gt`Snooze mode`}
                selection={mode}
                onSelectionChange={(value: CustomSnoozeInput["mode"]) => {
                  setMode(value);
                  setError(null);
                }}
                modifiers={[pickerStyle("segmented")]}
              >
                {modes.map((option) => (
                  <Text key={option.value} modifiers={[tag(option.value)]}>
                    {m(option.label)}
                  </Text>
                ))}
              </Picker>
              {mode === "date" ? (
                <DatePicker
                  title={gt`Snooze until`}
                  selection={date}
                  displayedComponents={["date", "hourAndMinute"]}
                  onDateChange={updateDate}
                  modifiers={[
                    datePickerStyle("wheel"),
                    labelsHidden(),
                    frame({ maxWidth: Infinity, minHeight: 180, maxHeight: 180 }),
                  ]}
                />
              ) : (
                <HStack spacing={0}>
                  <Picker
                    label={gt`Duration amount`}
                    selection={amount}
                    onSelectionChange={(value: number) => {
                      setAmount(value);
                      setError(null);
                    }}
                    modifiers={[
                      pickerStyle("wheel"),
                      labelsHidden(),
                      frame({ minWidth: 0, maxWidth: Infinity, minHeight: 180, maxHeight: 180 }),
                      clipped(),
                    ]}
                  >
                    {durationAmounts.map((value) => (
                      <Text
                        key={value}
                        modifiers={[tag(value), foregroundStyle(colors["--color-foreground"])]}
                      >
                        {String(value)}
                      </Text>
                    ))}
                  </Picker>
                  <Picker
                    label={gt`Duration unit`}
                    selection={unit}
                    onSelectionChange={(value: typeof unit) => {
                      setUnit(value);
                      setError(null);
                    }}
                    modifiers={[
                      pickerStyle("wheel"),
                      labelsHidden(),
                      frame({ minWidth: 0, maxWidth: Infinity, minHeight: 180, maxHeight: 180 }),
                      clipped(),
                    ]}
                  >
                    {units.map((option) => (
                      <Text
                        key={option.value}
                        modifiers={[
                          tag(option.value),
                          foregroundStyle(colors["--color-foreground"]),
                        ]}
                      >
                        {m(option.label)}
                      </Text>
                    ))}
                  </Picker>
                </HStack>
              )}
              {error ? (
                <Text
                  modifiers={[
                    font({ textStyle: "footnote" }),
                    foregroundStyle(colors["--color-danger-foreground"]),
                  ]}
                >
                  {error}
                </Text>
              ) : null}
            </VStack>
          </Host>
        )}
      </ScrollView>
    </Sheet>
  );
}
