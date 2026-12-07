import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { getSession } from "../lib/api";
import { savePendingInvite } from "../lib/invite";
import { LoadingScreen } from "../components/ui";

/**
 * Opened by an invite link: careconnect://join?code=ABCD2345
 * (or https://<your-domain>/join?code=… once a website forwards to the app).
 * Signed in: straight to joining. Not signed in: remember the code, sign in first.
 */
export default function JoinFromLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  useEffect(() => {
    (async () => {
      const clean = typeof code === "string" ? code.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 12) : "";
      const { token } = await getSession();
      if (!clean) return router.replace("/");
      if (token) return router.replace({ pathname: "/circle-setup", params: { code: clean } });
      await savePendingInvite(clean);
      router.replace("/auth");
    })();
  }, [code]);
  return <LoadingScreen />;
}
