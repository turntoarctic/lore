/** 注册页:官方 login block 同构布局;后端注册未开放,提交按钮恒 disabled。 */
import { useState } from "react";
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

interface Props {
  onSwitchLogin: () => void;
}

export default function RegisterPage({ onSwitchLogin }: Props) {
  const { t } = useTranslation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-950 p-4 text-gray-100">
      <Card className="w-full max-w-sm border-gray-800">
        <CardHeader>
          <CardTitle className="text-2xl">{t("auth.register")}</CardTitle>
          <CardDescription>{t("auth.registerDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form>
            <div className="flex flex-col gap-6">
              <div className="grid gap-2">
                <Label htmlFor="username">{t("auth.username")}</Label>
                <Input
                  id="username"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="password">{t("auth.password")}</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <Button type="submit" className="w-full" disabled>
                {t("auth.register")}
              </Button>
              <p className="text-center text-sm text-muted-foreground">
                {t("auth.registerDisabled")}
              </p>
            </div>
            <div className="mt-4 text-center text-sm text-muted-foreground">
              {t("auth.haveAccount")}{" "}
              <button
                type="button"
                onClick={onSwitchLogin}
                className="underline underline-offset-4 hover:text-gray-200"
              >
                {t("auth.login")}
              </button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
