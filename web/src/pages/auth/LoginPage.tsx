/** 登录页,布局按 DeepTutor (auth)/login:整页居中窄列(max-w-sm),
 *  品牌标题区在卡片外居中,rounded-2xl 卡片内 space-y-5 表单,
 *  全宽主按钮带 loading 文案,卡外注册引导行,底部 tagline。 */
import { useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        {/* 标题区(卡外,居中) */}
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Lore</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("auth.loginDesc")}</p>
        </div>

        <div className="rounded-2xl border px-8 py-8">
          <form onSubmit={handleSubmit}>
            <div className="flex flex-col gap-5">
              {error && (
                <div role="alert" className="rounded-lg px-3 py-2 text-sm text-destructive">
                  {error}
                </div>
              )}
              <div className="flex flex-col gap-2">
                <Label htmlFor="username">{t("auth.username")}</Label>
                <Input
                  id="username"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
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
                {busy ? t("auth.signing_in") : t("auth.loginSubmit")}
              </Button>
            </div>
          </form>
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

        <p className="mt-8 text-center text-[11px] text-muted-foreground">{t("auth.tagline")}</p>
      </div>
    </div>
  );
}