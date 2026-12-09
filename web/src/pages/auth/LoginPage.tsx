/** 登录页:官方 shadcn login-01 block 适配(Card + 现有 Button/Input/Label,暗色基调)。 */
import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login } from "@/lib/auth";
import type { AuthUser } from "../../contracts";

interface Props {
  onLogin: (user: AuthUser) => void;
  onSwitchRegister: () => void;
}

export default function LoginPage({ onLogin, onSwitchRegister }: Props) {
  const { t } = useTranslation();
  // 默认账户预填,与后端 ensure_default_user 同值
  const [username, setUsername] = useState("user@example.com");
  const [password, setPassword] = useState("12345678");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username || !password || busy) return;
    setBusy(true);
    setError(null);
    try {
      onLogin(await login({ username, password }));
    } catch {
      setError(t("auth.loginFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-2xl">{t("auth.login")}</CardTitle>
          <CardDescription>{t("auth.loginDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit}>
            <div className="flex flex-col gap-6">
              {error && (
                <div role="alert" className="rounded-lg border border-destructive px-3 py-2 text-sm text-destructive">
                  {error}
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor="username">{t("auth.username")}</Label>
                <Input
                  id="username"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="password">{t("auth.password")}</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {t("auth.loginSubmit")}
              </Button>
            </div>
            <div className="mt-4 text-center text-sm text-muted-foreground">
              {t("auth.noAccount")}{" "}
              <button
                type="button"
                onClick={onSwitchRegister}
                className="underline underline-offset-4 hover:text-foreground"
              >
                {t("auth.register")}
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
