from app.core.security import hash_password, verify_password


def test_password_hash_verification() -> None:
    password_hash = hash_password("strong-password-123")

    assert verify_password("strong-password-123", password_hash)
    assert not verify_password("wrong-password", password_hash)


def test_unhandled_500_preserves_cors_and_request_id_headers() -> None:
    from fastapi.testclient import TestClient

    from app.main import create_app

    isolated_app = create_app()

    @isolated_app.get("/__test_unhandled_error")
    def boom() -> None:
        raise RuntimeError("boom")

    test_client = TestClient(isolated_app, raise_server_exceptions=False)
    origin = "http://localhost:8081"
    response = test_client.get("/__test_unhandled_error", headers={"Origin": origin})

    assert response.status_code == 500
    assert response.headers.get("access-control-allow-origin") == origin
    assert response.headers.get("x-request-id")
    assert response.json()["code"] == "INTERNAL_ERROR"
