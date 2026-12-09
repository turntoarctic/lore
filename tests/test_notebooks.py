"""笔记本(收藏夹)域(Task 4):CRUD + 记录收纳/删除 + 级联删 + 工作区隔离。"""

from sqlalchemy import select

from lore.db.models import NotebookRecord

BASE = "/api/workspaces/{wid}/notebooks"


async def test_notebook_create_and_list_roundtrip(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    created = await client.post(
        url, json={"name": "错题本", "color": "amber"}, headers=auth
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["name"] == "错题本"
    assert body["color"] == "amber"
    assert body["id"]
    assert body["created_at"]

    items = (await client.get(url, headers=auth)).json()["items"]
    assert [n["id"] for n in items] == [body["id"]]


async def test_notebook_partial_update(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    notebook = (await client.post(url, json={"name": "单词本"}, headers=auth)).json()

    patched = await client.patch(
        f"{url}/{notebook['id']}",
        json={"name": "高频词", "color": "blue"},
        headers=auth,
    )
    assert patched.status_code == 200, patched.text
    body = patched.json()
    assert body["name"] == "高频词"
    assert body["color"] == "blue"


async def test_patch_null_semantics(client, auth, default_wid):
    """NOT NULL 列显式传 null → 422(校验拒绝),可空列传 null → 合法清空。"""
    url = BASE.format(wid=default_wid)
    notebook = (await client.post(url, json={"name": "收藏"}, headers=auth)).json()

    resp = await client.patch(f"{url}/{notebook['id']}", json={"name": None}, headers=auth)
    assert resp.status_code == 422

    # 可空列清空不动 name
    await client.patch(f"{url}/{notebook['id']}", json={"color": "red"}, headers=auth)
    resp = await client.patch(f"{url}/{notebook['id']}", json={"color": None}, headers=auth)
    assert resp.status_code == 200
    assert resp.json()["color"] is None
    assert resp.json()["name"] == "收藏"


async def test_add_and_list_records(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    notebook = (await client.post(url, json={"name": "片段"}, headers=auth)).json()
    records_url = f"{url}/{notebook['id']}/records"

    first = await client.post(
        records_url, json={"content": "快速排序平均 O(n log n)"}, headers=auth
    )
    assert first.status_code == 201, first.text
    body = first.json()
    assert body["content"] == "快速排序平均 O(n log n)"
    assert body["kind"] == "chat_snippet"  # 默认 kind
    assert body["summary"] is None
    assert body["conversation_id"] is None
    assert body["message_id"] is None
    assert body["id"]
    assert body["created_at"]

    second = await client.post(
        records_url,
        json={
            "content": "TCP 三次握手原文……",
            "summary": "握手流程",
            "kind": "chat_snippet",
            "conversation_id": "c-1",
            "message_id": "m-9",
        },
        headers=auth,
    )
    assert second.status_code == 201, second.text
    assert second.json()["conversation_id"] == "c-1"
    assert second.json()["message_id"] == "m-9"

    items = (await client.get(records_url, headers=auth)).json()["items"]
    assert [r["id"] for r in items] == [body["id"], second.json()["id"]]


async def test_record_delete(client, auth, default_wid):
    url = BASE.format(wid=default_wid)
    notebook = (await client.post(url, json={"name": "待删记录"}, headers=auth)).json()
    records_url = f"{url}/{notebook['id']}/records"
    record = (
        await client.post(records_url, json={"content": "x"}, headers=auth)
    ).json()

    deleted = await client.delete(f"{records_url}/{record['id']}", headers=auth)
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert (await client.get(records_url, headers=auth)).json()["items"] == []
    # 再删同一个 → 404
    assert (
        await client.delete(f"{records_url}/{record['id']}", headers=auth)
    ).status_code == 404


async def test_delete_notebook_cascades_records(client, app, auth, default_wid):
    """删笔记本级联删其 records:直接 select NotebookRecord 断言 0。"""
    url = BASE.format(wid=default_wid)
    notebook = (await client.post(url, json={"name": "连人带本"}, headers=auth)).json()
    records_url = f"{url}/{notebook['id']}/records"
    for i in range(2):
        await client.post(records_url, json={"content": f"r{i}"}, headers=auth)

    deleted = await client.delete(f"{url}/{notebook['id']}", headers=auth)
    assert deleted.status_code == 204
    assert deleted.content == b""
    assert (await client.get(url, headers=auth)).json()["items"] == []

    # 路由层:笔记本没了 → records 404
    assert (await client.get(records_url, headers=auth)).status_code == 404

    # 库层:records 一条不剩(服务里显式删,不靠 DB 级联)
    async with app.state.session_factory() as session:
        remaining = list((await session.execute(select(NotebookRecord))).scalars())
    assert remaining == []
    # 再删同一个笔记本 → 404
    assert (await client.delete(f"{url}/{notebook['id']}", headers=auth)).status_code == 404


async def test_notebooks_are_workspace_isolated(client, auth, auth_bob):
    # alice 建个人区 + 一个笔记本 + 一条记录
    created = await client.post(
        "/api/workspaces", json={"name": "alice-zone"}, headers=auth
    )
    assert created.status_code == 201
    wid = created.json()["id"]
    made = await client.post(
        f"/api/workspaces/{wid}/notebooks", json={"name": "alice-only"}, headers=auth
    )
    assert made.status_code == 201
    notebook_id = made.json()["id"]
    record = (
        await client.post(
            f"/api/workspaces/{wid}/notebooks/{notebook_id}/records",
            json={"content": "alice-only"},
            headers=auth,
        )
    ).json()

    nb_url = f"/api/workspaces/{wid}/notebooks"
    nb_path = f"{nb_url}/{notebook_id}"
    rec_path = f"{nb_path}/records/{record['id']}"

    # bob 直连 alice 的区 → 404(存在性不泄露)
    resp = await client.get(nb_url, headers=auth_bob)
    assert resp.status_code == 404
    assert resp.json() == {"detail": "workspace not found"}

    # 记录路由先按 (workspace_id, notebook_id) 解析笔记本 → bob 全 404
    assert (
        await client.post(
            f"{nb_path}/records", json={"content": "x"}, headers=auth_bob
        )
    ).status_code == 404
    assert (await client.get(f"{nb_path}/records", headers=auth_bob)).status_code == 404
    assert (await client.delete(rec_path, headers=auth_bob)).status_code == 404

    # 笔记本本体 PATCH/DELETE 同样 404
    assert (
        await client.patch(nb_path, json={"name": "hijack"}, headers=auth_bob)
    ).status_code == 404
    assert (await client.delete(nb_path, headers=auth_bob)).status_code == 404

    # alice 自己看得到
    items = (await client.get(nb_url, headers=auth)).json()["items"]
    assert [n["name"] for n in items] == ["alice-only"]
    rec_items = (
        await client.get(f"{nb_path}/records", headers=auth)
    ).json()["items"]
    assert [r["content"] for r in rec_items] == ["alice-only"]
