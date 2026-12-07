import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";

export const GREETING_LANGUAGES = ["English", "isiXhosa", "isiZulu", "Sesotho", "Setswana", "Afrikaans"] as const;
export type GreetingLanguage = (typeof GREETING_LANGUAGES)[number];

const KEY = "careconnect_greeting_language";

/** Greeting at the top of Today, in the language the person chose under More. */
export function greetingFor(language: GreetingLanguage, hour = new Date().getHours()) {
  switch (language) {
    case "isiXhosa":
      return "Molo";
    case "isiZulu":
      return "Sawubona";
    case "Sesotho":
      return "Dumela";
    case "Setswana":
      return "Dumela";
    case "Afrikaans":
      return hour < 12 ? "Goeiemôre" : hour < 18 ? "Goeiemiddag" : "Goeienaand";
    default:
      return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  }
}

export function useGreetingLanguage() {
  const [language, setLanguageState] = useState<GreetingLanguage>("English");
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => {
      if (v && (GREETING_LANGUAGES as readonly string[]).includes(v)) setLanguageState(v as GreetingLanguage);
    });
  }, []);
  const setLanguage = useCallback((v: GreetingLanguage) => {
    setLanguageState(v);
    AsyncStorage.setItem(KEY, v);
  }, []);
  return [language, setLanguage] as const;
}

/** Whether the "Get your circle ready" checklist on Today was hidden for a circle. */
export function useSetupHidden(circleId?: string) {
  const [hidden, setHidden] = useState<boolean | null>(null);
  const key = `careconnect_setup_hidden_${circleId}`;
  useEffect(() => {
    if (!circleId) return;
    AsyncStorage.getItem(key).then((v) => setHidden(v === "1"));
  }, [circleId, key]);
  const hide = useCallback(() => {
    setHidden(true);
    AsyncStorage.setItem(key, "1");
  }, [key]);
  return [hidden, hide] as const;
}
