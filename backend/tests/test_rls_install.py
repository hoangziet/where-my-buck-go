"""Row-level security installation works with pre-provisioned role membership."""

from unittest.mock import Mock

from where_my_buck_go.adapters.db import install_row_level_security


def test_preprovisioned_app_membership_does_not_require_admin_option() -> None:
    connection = Mock()
    connection.execute.return_value.scalar_one.side_effect = [True, "public"]
    connection.dialect.identifier_preparer.quote.return_value = "public"

    install_row_level_security(connection)

    statements = [call.args[0] for call in connection.exec_driver_sql.call_args_list]
    assert "GRANT wmbg_app TO CURRENT_USER" not in statements
    assert any(statement.startswith("CREATE POLICY owner_isolation") for statement in statements)


def test_new_app_role_is_granted_to_migrator() -> None:
    connection = Mock()
    connection.execute.return_value.scalar_one.side_effect = [False, "public"]
    connection.dialect.identifier_preparer.quote.return_value = "public"

    install_row_level_security(connection)

    statements = [call.args[0] for call in connection.exec_driver_sql.call_args_list]
    assert "GRANT wmbg_app TO CURRENT_USER" in statements
