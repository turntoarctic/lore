"""日历域(Task 3):事件 CRUD + from/to 交集边界 + 工作区隔离。"""

BASE = "/api/workspaces/{wid}/calendar/events"


def _make(title: str, start: str, end: str | None = None, **extra) -> dict:
    body = {"title": title, "start_at": start}
    if end is not None:
        body["end_at"] = end
    body.update(extra)
    return body


async def test_event_create_and_list_roundtrip(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    created = await client.post(
        url,
        json=_make(
            "408 模拟考",
            "2026-12-20T09:00:00Z",
            "2026-12-20T11:30:00Z",
            notes="带准考证",
            color="blue",
        ),
        headers=auth,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["title"] == "408 模拟考"
    assert body["all_day"] is False
    assert body["notes"] == "带准考证"
    assert body["color"] == "blue"
    assert body["start_at"].startswith("2026-12-20T09:00:00")
    assert body["end_at"].startswith("2026-12-20T11:30:00")
    assert body["id"]
    assert body["created_at"]

    # 无范围 GET = 全部事件
    items = (await client.get(url, headers=auth)).json()["items"]
    assert [e["id"] for e in items] == [body["id"]]


async def test_range_hit_miss_boundaries(client, auth, default_wid):
    """交集两端含:start 恰等于 to 命中;from 严格晚于 end 不命中;end 为 NULL 用 start。"""
    url = BASE.format(wid=default_wid)
    ev = (
        await client.post(
            url,
            json=_make("英语阅读", "2026-12-20T09:00:00Z", "2026-12-20T11:30:00Z"),
            headers=auth,
        )
    ).json()

    # 事件 start 恰等于 to → 命中
    hit = await client.get(
        url,
        params={"from": "2026-12-19T00:00:00Z", "to": "2026-12-20T09:00:00Z"},
        headers=auth,
    )
    assert [e["id"] for e in hit.json()["items"]] == [ev["id"]]

    # from 恰等于事件 end → 命中(两端含)
    hit = await client.get(
        url,
        params={"from": "2026-12-20T11:30:00Z", "to": "2026-12-21T00:00:00Z"},
        headers=auth,
    )
    assert [e["id"] for e in hit.json()["items"]] == [ev["id"]]

    # from 严格晚于事件 end → 不命中
    miss = await client.get(
        url,
        params={"from": "2026-12-20T11:30:01Z", "to": "2026-12-25T00:00:00Z"},
        headers=auth,
    )
    assert miss.json()["items"] == []

    # 窗口整体早于事件 start → 不命中
    miss = await client.get(
        url,
        params={"from": "2026-12-01T00:00:00Z", "to": "2026-12-19T23:59:59Z"},
        headers=auth,
    )
    assert miss.json()["items"] == []

    # end_at 为 NULL → 用 start_at 当有效 end
    open_ev = (
        await client.post(
            url, json=_make("随时背单词", "2026-12-21T08:00:00Z"), headers=auth
        )
    ).json()
    hit = await client.get(
        url,
        params={"from": "2026-12-21T08:00:00Z", "to": "2026-12-21T09:00:00Z"},
        headers=auth,
    )
    assert [e["id"] for e in hit.json()["items"]] == [open_ev["id"]]
    miss = await client.get(
        url,
        params={"from": "2026-12-21T08:00:01Z", "to": "2026-12-22T00:00:00Z"},
        headers=auth,
    )
    assert miss.json()["items"] == []


async def test_list_sorted_by_start_at(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    late = (
        await client.post(
            url, json=_make("晚的", "2026-12-25T09:00:00Z"), headers=auth
        )
    ).json()
    early = (
        await client.post(
            url, json=_make("早的", "2026-12-19T09:00:00Z"), headers=auth
        )
    ).json()
    items = (await client.get(url, headers=auth)).json()["items"]
    assert [e["id"] for e in items] == [early["id"], late["id"]]


async def test_all_day_cross_day_event(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    ev = (
        await client.post(
            url,
            json=_make(
                "政治冲刺营",
                "2026-12-22T00:00:00Z",
                "2026-12-23T23:59:59Z",
                all_day=True,
            ),
            headers=auth,
        )
    ).json()
    assert ev["all_day"] is True

    # 跨日尾段(12-23 全天窗口)仍命中
    hit = await client.get(
        url,
        params={"from": "2026-12-23T00:00:00Z", "to": "2026-12-23T23:59:59Z"},
        headers=auth,
    )
    assert [e["id"] for e in hit.json()["items"]] == [ev["id"]]
    # 跨日之前的 12-21 窗口不命中
    miss = await client.get(
        url,
        params={"from": "2026-12-21T00:00:00Z", "to": "2026-12-21T23:59:59Z"},
        headers=auth,
    )
    assert miss.json()["items"] == []


async def test_patch_updates_time_and_color(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    ev = (
        await client.post(
            url,
            json=_make(
                "数学冲刺", "2026-12-20T09:00:00Z", "2026-12-20T11:00:00Z", notes="错题本"
            ),
            headers=auth,
        )
    ).json()

    patched = await client.patch(
        f"{url}/{ev['id']}",
        json={
            "start_at": "2026-12-21T14:00:00Z",
            "end_at": "2026-12-21T16:00:00Z",
            "color": "red",
        },
        headers=auth,
    )
    assert patched.status_code == 200, patched.text
    body = patched.json()
    assert body["start_at"].startswith("2026-12-21T14:00:00")
    assert body["end_at"].startswith("2026-12-21T16:00:00")
    assert body["color"] == "red"
    assert body["title"] == "数学冲刺"  # 未给出的字段不动
    assert body["notes"] == "错题本"

    # 改时间后旧窗口不再命中、新窗口命中
    old_win = await client.get(
        url,
        params={"from": "2026-12-20T00:00:00Z", "to": "2026-12-20T23:59:59Z"},
        headers=auth,
    )
    assert old_win.json()["items"] == []
    new_win = await client.get(
        url,
        params={"from": "2026-12-21T00:00:00Z", "to": "2026-12-21T23:59:59Z"},
        headers=auth,
    )
    assert [e["id"] for e in new_win.json()["items"]] == [ev["id"]]


async def test_patch_null_semantics(client, auth, default_wid):
    """NOT NULL 列显式传 null → 422(校验拒绝),可空列传 null → 合法清空。"""
    url = BASE.format(wid=default_wid)
    ev = (
        await client.post(
            url,
            json=_make(
                "单词", "2026-12-20T09:00:00Z", "2026-12-20T10:00:00Z", notes="list-10"
            ),
            headers=auth,
        )
    ).json()

    # NOT NULL 列:title / all_day / start_at
    assert (
        await client.patch(f"{url}/{ev['id']}", json={"title": None}, headers=auth)
    ).status_code == 422
    assert (
        await client.patch(f"{url}/{ev['id']}", json={"start_at": None}, headers=auth)
    ).status_code == 422
    assert (
        await client.patch(f"{url}/{ev['id']}", json={"all_day": None}, headers=auth)
    ).status_code == 422

    # 可空列清空不动 NOT NULL 列
    resp = await client.patch(
        f"{url}/{ev['id']}", json={"notes": None, "end_at": None}, headers=auth
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["notes"] is None
    assert body["end_at"] is None
    assert body["title"] == "单词"
    assert body["start_at"].startswith("2026-12-20T09:00:00")


async def test_event_delete(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    ev = (
        await client.post(
            url, json=_make("待删", "2026-12-20T09:00:00Z"), headers=auth
        )
    ).json()

    deleted = await client.delete(f"{url}/{ev['id']}", headers=auth)
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert (await client.get(url, headers=auth)).json()["items"] == []
    # 再删同一个 → 404
    assert (
        await client.delete(f"{url}/{ev['id']}", headers=auth)
    ).status_code == 404


async def test_events_are_workspace_isolated(client, auth, auth_bob):
    # alice 建个人区 + 一条事件
    created = await client.post(
        "/api/workspaces", json={"name": "alice-zone"}, headers=auth
    )
    assert created.status_code == 201
    wid = created.json()["id"]
    made = await client.post(
        f"/api/workspaces/{wid}/calendar/events",
        json=_make("alice-only", "2026-12-20T09:00:00Z"),
        headers=auth,
    )
    assert made.status_code == 201
    event_id = made.json()["id"]

    # bob 直连 alice 的区 → 404(存在性不泄露);PATCH/DELETE 同样 404
    resp = await client.get(f"/api/workspaces/{wid}/calendar/events", headers=auth_bob)
    assert resp.status_code == 404
    assert resp.json() == {"detail": "workspace not found"}
    assert (
        await client.patch(
            f"/api/workspaces/{wid}/calendar/events/{event_id}",
            json={"color": "red"},
            headers=auth_bob,
        )
    ).status_code == 404
    assert (
        await client.delete(
            f"/api/workspaces/{wid}/calendar/events/{event_id}", headers=auth_bob
        )
    ).status_code == 404

    # alice 自己看得到
    items = (
        await client.get(f"/api/workspaces/{wid}/calendar/events", headers=auth)
    ).json()["items"]
    assert [e["title"] for e in items] == ["alice-only"]
