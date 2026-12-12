from app.models.user import User
from app.utils.jwt import hash_password, verify_password


def _usuario():
    return User("Atleta", "atleta@example.com", hash_password("1234"), "2000-01-01", 177, 80, "Hipertrofia")


def test_verificar_contrasena_correcta():
    assert verify_password("1234", _usuario().contrasena)


def test_verificar_contrasena_incorrecta():
    assert not verify_password("otra", _usuario().contrasena)


def test_email_y_to_dict():
    u = _usuario()
    assert u.email == "atleta@example.com"
    d = u.to_dict()
    assert d["email"] == "atleta@example.com"
    assert "contrasena" not in d


def test_fecha_creacion_por_defecto():
    assert _usuario().fecha_creacion is not None
