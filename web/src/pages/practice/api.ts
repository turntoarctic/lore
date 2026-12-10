/** 练习域 API:题目列表/LLM 生成/作答评分/summary(挂 /api/workspaces/{wid}/practice)。 */
import type {
  AttemptInfo,
  GenerateRequest,
  PracticeSummary,
  QuestionInfo,
  QuestionList,
} from "../../contracts";
import i18n from "../../i18n";
import { BASE, check } from "../../lib/api-client";
import { authHeaders } from "../../lib/auth";

/** 非 2xx 时带 detail 抛错(练习后端把失败原因放进 {detail},如 502 生成失败),否则解析 JSON */
async function checkDetail<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(
      body?.detail || i18n.t("lib.request_failed", { status: res.status }),
    );
  }
  return (await res.json()) as T;
}

/** 题目列表(due=true 只留下次复习时间已到或从未排期的题,最新在前) */
export async function listQuestions(
  workspaceId: string,
  due = false,
): Promise<QuestionInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/practice/questions?due=${due}`,
    { headers: authHeaders() },
  );
  return (await check<QuestionList>(res)).items;
}

/** 从文档生成题目(需 LLM key;失败 502,原样带出 detail,不入库半成品) */
export async function generateQuestions(
  workspaceId: string,
  body: GenerateRequest,
): Promise<QuestionInfo[]> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/practice/generate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(body),
    },
  );
  return (await checkDetail<QuestionList>(res)).items;
}

/** 记录一次作答并推进该题 SRS 调度(四档) */
export async function recordAttempt(
  workspaceId: string,
  questionId: string,
  grade: "again" | "hard" | "good" | "easy",
): Promise<AttemptInfo> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/practice/questions/${encodeURIComponent(questionId)}/attempt`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify({ grade }),
    },
  );
  return checkDetail<AttemptInfo>(res);
}

/** 删除题目及其作答记录(204) */
export async function deleteQuestion(
  workspaceId: string,
  questionId: string,
): Promise<void> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/practice/questions/${encodeURIComponent(questionId)}`,
    { method: "DELETE", headers: authHeaders() },
  );
  if (!res.ok) throw new Error(i18n.t("lib.request_failed", { status: res.status }));
}

/** {total, due, mistakes, mistake_ids};mistakes = 最新一次作答为「再来」的题数 */
export async function practiceSummary(workspaceId: string): Promise<PracticeSummary> {
  const res = await fetch(
    `${BASE}/workspaces/${encodeURIComponent(workspaceId)}/practice/summary`,
    { headers: authHeaders() },
  );
  return check<PracticeSummary>(res);
}
