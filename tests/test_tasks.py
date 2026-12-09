"""看板域(Task 2):任务 CRUD + 归档过滤 + 排序 + 工作区隔离。"""

BASE = "/api/workspaces/{wid}/tasks"


async def test_task_create_and_list_roundtrip(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    created = await client.post(
        url,
        json={
            "title": "刷 408 真题",
            "status": "doing",
            "note": "2019 卷",
            "due_date": "2026-12-20",
            "color": "blue",
        },
        headers=auth,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["title"] == "刷 408 真题"
    assert body["status"] == "doing"
    assert body["note"] == "2019 卷"
    assert body["due_date"] == "2026-12-20"
    assert body["color"] == "blue"
    assert body["archived"] is False
    assert body["position"] == 0
    assert body["id"]
    assert body["created_at"]

    items = (await client.get(url, headers=auth)).json()["items"]
    assert [t["id"] for t in items] == [body["id"]]


async def test_task_partial_update(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    task = (await client.post(url, json={"title": "背单词"}, headers=auth)).json()

    # 只动给出的字段:status/due_date/color 一次改,其余保持原值
    patched = await client.patch(
        f"{url}/{task['id']}",
        json={"status": "done", "due_date": "2026-12-25", "color": "green"},
        headers=auth,
    )
    assert patched.status_code == 200, patched.text
    body = patched.json()
    assert body["status"] == "done"
    assert body["due_date"] == "2026-12-25"
    assert body["color"] == "green"
    assert body["title"] == "背单词"  # 未给出的字段不动
    assert body["note"] is None


async def test_patch_null_semantics(client, auth, default_wid):
    """NOT NULL 列显式传 null → 422(校验拒绝),可空列传 null → 合法清空。"""
    url = BASE.format(wid=default_wid)
    task = (await client.post(url, json={"title": "背单词"}, headers=auth)).json()

    resp = await client.patch(f"{url}/{task['id']}", json={"title": None}, headers=auth)
    assert resp.status_code == 422

    # 可空列清空不动 title
    await client.patch(f"{url}/{task['id']}", json={"note": "有笔记"}, headers=auth)
    resp = await client.patch(f"{url}/{task['id']}", json={"note": None}, headers=auth)
    assert resp.status_code == 200
    assert resp.json()["note"] is None
    assert resp.json()["title"] == "背单词"


async def test_task_archive_filter(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    kept = (await client.post(url, json={"title": "进行中"}, headers=auth)).json()
    archived = (await client.post(url, json={"title": "已归档"}, headers=auth)).json()
    assert (
        await client.patch(
            f"{url}/{archived['id']}", json={"archived": True}, headers=auth
        )
    ).status_code == 200

    # 默认列表 = 仅未归档
    default_items = (await client.get(url, headers=auth)).json()["items"]
    assert [t["id"] for t in default_items] == [kept["id"]]

    # ?archived=true = 仅归档(过滤,不是并集)
    archived_items = (
        await client.get(url, params={"archived": "true"}, headers=auth)
    ).json()["items"]
    assert [t["id"] for t in archived_items] == [archived["id"]]
    assert archived_items[0]["archived"] is True


async def test_board_sort_status_then_position(client, auth, default_wid):
    """列序 todo<doing<done,同列内 position 升序。"""
    url = BASE.format(wid=default_wid)
    done = (await client.post(url, json={"title": "d", "status": "done"}, headers=auth)).json()
    doing = (await client.post(url, json={"title": "g", "status": "doing"}, headers=auth)).json()
    todo_b = (await client.post(url, json={"title": "b"}, headers=auth)).json()
    todo_a = (await client.post(url, json={"title": "a"}, headers=auth)).json()
    # 同列内 position 决定先后
    await client.patch(f"{url}/{todo_a['id']}", json={"position": 1}, headers=auth)
    await client.patch(f"{url}/{todo_b['id']}", json={"position": -1}, headers=auth)

    items = (await client.get(url, headers=auth)).json()["items"]
    assert [t["id"] for t in items] == [
        todo_b["id"],
        todo_a["id"],
        doing["id"],
        done["id"],
    ]


async def test_task_delete(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    task = (await client.post(url, json={"title": "待删"}, headers=auth)).json()

    deleted = await client.delete(f"{url}/{task['id']}", headers=auth)
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert (await client.get(url, headers=auth)).json()["items"] == []
    # 再删同一个 → 404
    assert (await client.delete(f"{url}/{task['id']}", headers=auth)).status_code == 404


async def test_tasks_are_workspace_isolated(client, auth, auth_bob):
    # alice 建个人区 + 一条任务
    created = await client.post(
        "/api/workspaces", json={"name": "alice-zone"}, headers=auth
    )
    assert created.status_code == 201
    wid = created.json()["id"]
    made = await client.post(
        f"/api/workspaces/{wid}/tasks", json={"title": "alice-only"}, headers=auth
    )
    assert made.status_code == 201
    task_id = made.json()["id"]

    # bob 直连 alice 的区 → 404(存在性不泄露);PATCH/DELETE 同样 404
    resp = await client.get(f"/api/workspaces/{wid}/tasks", headers=auth_bob)
    assert resp.status_code == 404
    assert resp.json() == {"detail": "workspace not found"}
    assert (
        await client.patch(
            f"/api/workspaces/{wid}/tasks/{task_id}",
            json={"status": "done"},
            headers=auth_bob,
        )
    ).status_code == 404
    assert (
        await client.delete(
            f"/api/workspaces/{wid}/tasks/{task_id}", headers=auth_bob
        )
    ).status_code == 404

    # alice 自己看得到
    items = (await client.get(f"/api/workspaces/{wid}/tasks", headers=auth)).json()[
        "items"
    ]
    assert [t["title"] for t in items] == ["alice-only"]
