"""认证、权限隔离、摘要数字。"""

from __future__ import annotations

from tests.conftest import create_trip, register, upload


def test_requires_login(client):
    assert client.get("/api/trips").status_code == 401
    assert client.post("/api/trips", json={"title": "x"}).status_code == 401


def test_register_login_logout_cycle(client):
    register(client, "traveler@example.com")
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "traveler@example.com"

    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401

    assert client.post(
        "/api/auth/login", json={"email": "traveler@example.com", "password": "password123"}
    ).status_code == 200
    assert client.get("/api/auth/me").status_code == 200


def test_wrong_password_and_duplicate_email(client):
    register(client, "a@example.com")
    assert client.post(
        "/api/auth/login", json={"email": "a@example.com", "password": "wrong-password"}
    ).status_code == 401
    assert client.post(
        "/api/auth/register", json={"email": "a@example.com", "password": "password123"}
    ).status_code == 409
    assert client.post(
        "/api/auth/register", json={"email": "not-an-email", "password": "password123"}
    ).status_code in (400, 422)


def test_trip_isolation_between_users(client, jpeg_factory):
    register(client, "a@example.com")
    trip = create_trip(client, "京都三日")
    a_trip_id = trip["id"]
    assert upload(client, a_trip_id, jpeg_factory("IMG_20240315_100000.jpg"))["status"] == 201

    client.post("/api/auth/logout")
    register(client, "b@example.com")
    assert client.get("/api/trips").json() == []
    assert client.get(f"/api/trips/{a_trip_id}").status_code == 404
    assert client.get(f"/api/trips/{a_trip_id}/assets").status_code == 404

    other = create_trip(client, "别人的旅行")
    assert client.get(f"/api/trips/{other['id']}").status_code == 200


def test_summary_reports_upload_state(client, jpeg_factory):
    register(client)
    trip = create_trip(client)
    upload(client, trip["id"], jpeg_factory("IMG_20240315_100000.jpg"))

    summary = client.get(f"/api/trips/{trip['id']}").json()["summary"]
    assert summary["assets"] == 1
    assert summary["images"] == 1
    assert summary["videos"] == 0
    assert summary["processing"] == 1  # worker 还没跑
    assert summary["days"] == 0
    assert summary["start_date"] is None


def test_signed_thumb_url_works_and_rejects_tampering(client, jpeg_factory):
    from tests.conftest import drain_worker

    register(client)
    trip = create_trip(client)
    asset_id = upload(client, trip["id"], jpeg_factory("IMG_20240315_100000.jpg"))["body"]["id"]
    drain_worker()

    item = client.get(f"/api/trips/{trip['id']}/assets").json()["items"][0]
    assert item["thumb_url"]

    ok = client.get(item["thumb_url"])
    assert ok.status_code == 200
    assert ok.headers["content-type"] == "image/webp"
    assert ok.headers["content-length"] != "0"

    # 篡改签名
    bad = item["thumb_url"][:-4] + "0000"
    assert client.get(bad).status_code == 403

    # 原图不对外提供
    original_url = item["thumb_url"].replace("thumb_1024", "original")
    assert client.get(original_url).status_code == 403
