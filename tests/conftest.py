"""Configuración común de pruebas: base de datos SQLite temporal y claves ficticias.

Se fija el entorno ANTES de importar la app, porque `config` y `app.utils.jwt`
leen las variables al importarse. Nunca se usa la base de datos real.
"""
import os
import tempfile

_DB_FILE = os.path.join(tempfile.mkdtemp(prefix="dorfin-test-"), "test.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_DB_FILE}"
os.environ["SECRET_KEY"] = "clave-solo-para-pruebas"
os.environ["ENV"] = "test"
os.environ.pop("GMAIL_USER", None)
os.environ.pop("GMAIL_APP_PASSWORD", None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


@pytest.fixture(scope="session")
def client():
    from main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def usuario(client):
    """Registra un usuario ficticio nuevo y devuelve la respuesta con sus tokens."""
    import uuid
    body = {
        "nombre": "Atleta Prueba",
        "email": f"atleta-{uuid.uuid4().hex[:8]}@example.com",
        "contrasena": "contrasena-de-prueba",
        "fecha_nacimiento": "2000-01-01",
        "altura": 175,
        "peso": 75,
        "meta": "Hipertrofia",
    }
    r = client.post("/auth/register", json=body)
    assert r.status_code == 201, r.text
    return {**r.json(), "credenciales": body}
