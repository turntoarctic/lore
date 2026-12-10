"""练习域(Task 6):题库生成 + SRS-lite 复习 + 工作区隔离。"""

import json
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from lore.db.models import Attempt, Document, Question, utcnow
from lore.practice import service as practice_service

BASE = "/api/workspaces/{wid}/practice"

NOW = datetime(2026, 12, 9, 12, 0, 0, tzinfo=timezone.utc)

CONTENT = (
    "传输层是 OSI 七层模型中的第四层,负责端到端的可靠传输。\n\n"
    "TCP 通过三次握手同步序列号,确保双方具备收发能力。"
)

PAYLOAD = [
    {
        "question": "OSI 七层模型中传输层是第几层?",
        "options": ["第三层", "第四层", "第五层", "第六层"],
        "answer": "第四层",
        "explanation": "物理、数据链路、网络之后是传输层,第四层。",
    },
    {
        "question": "TCP 三次握手的目的?",
        "options": None,
        "answer": "同步序列号并确认双方收发能力",
        "explanation": None,
    },
]


def _fenced_json(items: list[dict]) -> str:
    return "```json\n" + json.dumps(items, ensure_ascii=False) + "\n```"


class QFake:
    """单轮回 ```json 围栏数组的微型 provider(对照 fakes.FakeLLMProvider 签名)。"""

    def __init__(self, payload: list[dict]) -> None:
        self.payload = payload
        self.calls = 0

    async def stream_completion(self, *, system, messages, tools):
        self.calls += 1
        text = _fenced_json(self.payload)
        yield {"type": "text_delta", "text": text}
        yield {
            "type": "response",
            "message": SimpleNamespace(stop_reason="end_turn", content=[]),
        }


class JunkFake:
    """只回废话,解析不出 JSON 数组。"""

    async def stream_completion(self, *, system, messages, tools):
        yield {"type": "text_delta", "text": "抱歉,我无法完成这个请求。"}
        yield {
            "type": "response",
            "message": SimpleNamespace(stop_reason="end_turn", content=[]),
        }


class ExplodingFake:
    """provider 中途炸掉。"""

    async def stream_completion(self, *, system, messages, tools):
        raise RuntimeError("provider down")
        yield  # pragma: no cover — 使其成为 async generator


async def _seed_doc(app, wid: str, doc_id: str = "doc-1") -> str:
    async with app.state.session_factory() as session:
        session.add(
            Document(
                id=doc_id,
                workspace_id=wid,
                filename="408.txt",
                content=CONTENT,
                chunk_count=0,
                created_at=utcnow(),
            )
        )
        await session.commit()
    return doc_id


def _question(qid: str, wid: str, **kw) -> Question:
    return Question(
        id=qid,
        workspace_id=wid,
        question="题干",
        answer="答案",
        kind="qa",
        interval_days=0,
        created_at=utcnow(),
        **kw,
    )


# --- next_due_for:四档纯函数 ---


async def test_next_due_for_four_grades():
    assert practice_service.next_due_for("again", 3, NOW) == (0, NOW)

    assert practice_service.next_due_for("hard", 0, NOW) == (1, NOW + timedelta(days=1))
    assert practice_service.next_due_for("hard", 3, NOW) == (3, NOW + timedelta(days=3))

    assert practice_service.next_due_for("good", 0, NOW) == (1, NOW + timedelta(days=1))
    assert practice_service.next_due_for("good", 2, NOW) == (3, NOW + timedelta(days=3))

    assert practice_service.next_due_for("easy", 0, NOW) == (2, NOW + timedelta(days=2))
    assert practice_service.next_due_for("easy", 3, NOW) == (6, NOW + timedelta(days=6))


# --- generate ---


async def test_generate_persists_questions(client, auth, default_wid, app):
    doc_id = await _seed_doc(app, default_wid)
    provider = QFake(PAYLOAD)
    app.state.provider = provider

    resp = await client.post(
        f"{BASE.format(wid=default_wid)}/generate",
        json={"doc_id": doc_id},
        headers=auth,
    )
    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    assert len(items) == 2
    assert provider.calls == 1  # 单轮 provider 调用

    first, second = items
    assert first["doc_id"] == doc_id
    assert first["question"] == PAYLOAD[0]["question"]
    assert first["options"] == PAYLOAD[0]["options"]
    assert first["answer"] == PAYLOAD[0]["answer"]
    assert first["explanation"] == PAYLOAD[0]["explanation"]
    assert first["kind"] == "qa"
    assert first["interval_days"] == 0
    assert first["next_due"] is None
    assert second["options"] is None  # 简答题:options 为 null

    listed = (await client.get(f"{BASE.format(wid=default_wid)}/questions", headers=auth)).json()
    assert [q["id"] for q in listed["items"]] == [first["id"], second["id"]]


async def test_generate_missing_doc_404(client, auth, default_wid, app):
    app.state.provider = QFake(PAYLOAD)
    resp = await client.post(
        f"{BASE.format(wid=default_wid)}/generate",
        json={"doc_id": "no-such-doc"},
        headers=auth,
    )
    assert resp.status_code == 404


async def test_generate_junk_provider_502_and_nothing_persisted(client, auth, default_wid, app):
    doc_id = await _seed_doc(app, default_wid)
    app.state.provider = JunkFake()

    resp = await client.post(
        f"{BASE.format(wid=default_wid)}/generate",
        json={"doc_id": doc_id},
        headers=auth,
    )
    assert resp.status_code == 502
    items = (await client.get(f"{BASE.format(wid=default_wid)}/questions", headers=auth)).json()["items"]
    assert items == []  # 失败路径不落库


async def test_generate_provider_crash_502(client, auth, default_wid, app):
    doc_id = await _seed_doc(app, default_wid)
    app.state.provider = ExplodingFake()

    resp = await client.post(
        f"{BASE.format(wid=default_wid)}/generate",
        json={"doc_id": doc_id},
        headers=auth,
    )
    assert resp.status_code == 502
    items = (await client.get(f"{BASE.format(wid=default_wid)}/questions", headers=auth)).json()["items"]
    assert items == []


async def test_generate_count_bounds(client, auth, default_wid, app):
    url = f"{BASE.format(wid=default_wid)}/generate"
    assert (
        await client.post(url, json={"doc_id": "d", "count": 0}, headers=auth)
    ).status_code == 422
    assert (
        await client.post(url, json={"doc_id": "d", "count": 11}, headers=auth)
    ).status_code == 422


@pytest.mark.parametrize(
    "payload",
    [
        pytest.param(["题1", "题2"], id="bare-scalars"),
        pytest.param(
            [{"question": "q", "answer": "a", "options": [{"label": "A"}]}],
            id="options-non-str",
        ),
        pytest.param(
            [{"question": "q", "answer": "a", "explanation": {"why": "x"}}],
            id="explanation-dict",
        ),
    ],
)
async def test_generate_rejects_malformed_payloads(
    client, auth, default_wid, app, payload
):
    """元素形状不合格 → 502,半成品不入库,列表端点不被毒行打挂。"""
    doc_id = await _seed_doc(app, default_wid)
    app.state.provider = QFake(payload)
    url = BASE.format(wid=default_wid)

    resp = await client.post(
        f"{url}/generate", json={"doc_id": doc_id}, headers=auth
    )
    assert resp.status_code == 502, resp.text

    listing = await client.get(f"{url}/questions", headers=auth)
    assert listing.status_code == 200
    assert listing.json()["items"] == []


# --- attempt + 调度更新 ---


async def _generate_two(app, client, auth, default_wid) -> tuple[str, str]:
    doc_id = await _seed_doc(app, default_wid)
    app.state.provider = QFake(PAYLOAD)
    resp = await client.post(
        f"{BASE.format(wid=default_wid)}/generate",
        json={"doc_id": doc_id},
        headers=auth,
    )
    assert resp.status_code == 200, resp.text
    first, second = resp.json()["items"]
    return first["id"], second["id"]


async def test_attempt_updates_schedule(client, auth, default_wid, app):
    q_good, q_again = await _generate_two(app, client, auth, default_wid)
    url = BASE.format(wid=default_wid)

    made = await client.post(
        f"{url}/questions/{q_good}/attempt", json={"grade": "good"}, headers=auth
    )
    assert made.status_code == 200, made.text
    body = made.json()
    assert body["question_id"] == q_good
    assert body["grade"] == "good"
    assert body["id"]
    assert body["created_at"]

    items = (await client.get(f"{url}/questions", headers=auth)).json()["items"]
    by_id = {q["id"]: q for q in items}
    assert by_id[q_good]["interval_days"] == 1
    due = datetime.fromisoformat(by_id[q_good]["next_due"])
    assert due > datetime.now(timezone.utc).replace(tzinfo=None)  # 排到未来

    # again:间隔清零、立即到期
    made = await client.post(
        f"{url}/questions/{q_again}/attempt", json={"grade": "again"}, headers=auth
    )
    assert made.status_code == 200
    items = (await client.get(f"{url}/questions", headers=auth)).json()["items"]
    by_id = {q["id"]: q for q in items}
    assert by_id[q_again]["interval_days"] == 0
    assert by_id[q_again]["next_due"] is not None

    # 白名单外 grade → 422;不存在的题 → 404
    assert (
        await client.post(
            f"{url}/questions/{q_good}/attempt", json={"grade": "bad"}, headers=auth
        )
    ).status_code == 422
    assert (
        await client.post(
            f"{url}/questions/no-such-q/attempt", json={"grade": "good"}, headers=auth
        )
    ).status_code == 404


async def test_due_only_filter(client, auth, default_wid, app):
    q_due, q_future = await _generate_two(app, client, auth, default_wid)
    url = BASE.format(wid=default_wid)

    await client.post(
        f"{url}/questions/{q_future}/attempt", json={"grade": "good"}, headers=auth
    )

    default_items = (await client.get(f"{url}/questions", headers=auth)).json()["items"]
    assert {q["id"] for q in default_items} == {q_due, q_future}

    due_items = (
        await client.get(f"{url}/questions", params={"due": "true"}, headers=auth)
    ).json()["items"]
    assert [q["id"] for q in due_items] == [q_due]  # next_due NULL 算到期,未来不算

    due_false = (
        await client.get(f"{url}/questions", params={"due": "false"}, headers=auth)
    ).json()["items"]
    assert {q["id"] for q in due_false} == {q_due, q_future}


async def test_due_boundary_next_due_equals_now(app, monkeypatch):
    """next_due == now 算到期;纯过期的下一秒不算。"""
    async with app.state.session_factory() as session:
        session.add(
            _question("q-eq", "ws-x", next_due=NOW)
        )
        session.add(
            _question("q-future", "ws-x", next_due=NOW + timedelta(seconds=1))
        )
        await session.commit()

    monkeypatch.setattr(practice_service, "utcnow", lambda: NOW)
    async with app.state.session_factory() as session:
        due = await practice_service.list_questions(session, "ws-x", due_only=True)
        assert [q.id for q in due] == ["q-eq"]


# --- summary ---


async def test_summary_latest_attempt_semantics(client, auth, default_wid, app):
    q1, q2, q3 = None, None, None
    doc_id = await _seed_doc(app, default_wid)
    app.state.provider = QFake(PAYLOAD + [dict(PAYLOAD[0], question="第三题?")])
    made = await client.post(
        f"{BASE.format(wid=default_wid)}/generate",
        json={"doc_id": doc_id},
        headers=auth,
    )
    assert made.status_code == 200, made.text
    q1, q2, q3 = [q["id"] for q in made.json()["items"]]
    url = BASE.format(wid=default_wid)

    # q1 最新 again → 错题;q2 先 again 后 good → 不是错题;q3 无作答
    await client.post(f"{url}/questions/{q1}/attempt", json={"grade": "again"}, headers=auth)
    await client.post(f"{url}/questions/{q2}/attempt", json={"grade": "again"}, headers=auth)
    await client.post(f"{url}/questions/{q2}/attempt", json={"grade": "good"}, headers=auth)

    s = (await client.get(f"{url}/summary", headers=auth)).json()
    # due = q1(again → 立即到期)+ q3(未排期);q2 最新 good 已排到未来
    assert (s["total"], s["due"], s["mistakes"]) == (3, 2, 1)
    assert s["mistake_ids"] == [q1]

    # q1 翻盘后不再是错题;q1/q2 排到未来,只剩 q3 到期
    await client.post(f"{url}/questions/{q1}/attempt", json={"grade": "good"}, headers=auth)
    s = (await client.get(f"{url}/summary", headers=auth)).json()
    assert (s["total"], s["due"], s["mistakes"]) == (3, 1, 0)
    assert s["mistake_ids"] == []


# --- delete ---


async def test_delete_question_cascades_attempts(client, auth, default_wid, app):
    async with app.state.session_factory() as session:
        session.add(_question("q-del", default_wid))
        session.add(
            Attempt(
                id="a-1",
                question_id="q-del",
                workspace_id=default_wid,
                grade="good",
                created_at=utcnow(),
            )
        )
        await session.commit()

    deleted = await client.delete(
        f"{BASE.format(wid=default_wid)}/questions/q-del", headers=auth
    )
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert (
        await client.get(f"{BASE.format(wid=default_wid)}/questions", headers=auth)
    ).json()["items"] == []

    async with app.state.session_factory() as session:
        leftovers = (
            await session.execute(select(Attempt).where(Attempt.question_id == "q-del"))
        ).scalars().all()
        assert leftovers == []

    assert (
        await client.delete(
            f"{BASE.format(wid=default_wid)}/questions/q-del", headers=auth
        )
    ).status_code == 404


# --- 工作区隔离 ---


async def test_practice_is_workspace_isolated(client, auth, auth_bob, app):
    created = await client.post(
        "/api/workspaces", json={"name": "alice-zone"}, headers=auth
    )
    assert created.status_code == 201
    wid = created.json()["id"]

    doc_id = await _seed_doc(app, wid)
    app.state.provider = QFake(PAYLOAD)
    made = await client.post(
        f"{BASE.format(wid=wid)}/generate", json={"doc_id": doc_id}, headers=auth
    )
    assert made.status_code == 200, made.text
    qids = [q["id"] for q in made.json()["items"]]
    qid = qids[0]

    # bob 直连 alice 的区 → 404(存在性不泄露)
    assert (
        await client.get(f"{BASE.format(wid=wid)}/questions", headers=auth_bob)
    ).status_code == 404
    assert (
        await client.post(
            f"{BASE.format(wid=wid)}/questions/{qid}/attempt",
            json={"grade": "good"},
            headers=auth_bob,
        )
    ).status_code == 404
    assert (
        await client.delete(
            f"{BASE.format(wid=wid)}/questions/{qid}", headers=auth_bob
        )
    ).status_code == 404
    assert (
        await client.post(
            f"{BASE.format(wid=wid)}/generate", json={"doc_id": doc_id}, headers=auth_bob
        )
    ).status_code == 404
    assert (
        await client.get(f"{BASE.format(wid=wid)}/summary", headers=auth_bob)
    ).status_code == 404

    # alice 自己可见
    items = (await client.get(f"{BASE.format(wid=wid)}/questions", headers=auth)).json()["items"]
    assert [q["id"] for q in items] == qids
