"""Pruebas unitarias de las funciones puras de supabase/migrar_desde_planilla.py (sin red, sin tocar datos)."""

import importlib.util
from pathlib import Path

import pytest

RUTA = Path(__file__).resolve().parents[1] / 'supabase' / 'migrar_desde_planilla.py'
spec = importlib.util.spec_from_file_location('migrar_desde_planilla', RUTA)
migrar = importlib.util.module_from_spec(spec)
spec.loader.exec_module(migrar)


def test_limpiar_colapsa_espacios_y_normaliza():
    assert migrar.limpiar('  Doña \t Marta\u00a0Pérez ') == 'Doña Marta Pérez'
    assert migrar.limpiar(None) == ''
    assert migrar.limpiar(12) == '12'


def test_norm_es_minuscula_y_limpia():
    assert migrar.norm("  FEDE   D'Angelo ") == "fede d'angelo"


def test_txt_celdas_numericas_como_texto():
    assert migrar.txt(99123456.0) == '99123456'
    assert migrar.txt(None) == ''
    assert migrar.txt(' abc ') == 'abc'


@pytest.mark.parametrize(
    ('entrada', 'esperado'),
    [(5, '5'), (5.0, '5'), (0.1, '0.1'), (1e-7, '0.0000001'), (None, '0'), ('', '0'), ('12,5', '12.5')],
)
def test_num_texto_exacto(entrada, esperado):
    assert migrar.num(entrada) == esperado


def test_num_rechaza_bool():
    with pytest.raises(ValueError, match='bool'):
        migrar.num(True)


@pytest.mark.parametrize(
    ('entrada', 'esperado'),
    [(1.23456, '1.235'), (2, '2'), (2.5, '2.5'), (0, '0'), (0.0004, '0')],
)
def test_r3_redondea_a_tres_decimales(entrada, esperado):
    assert migrar.r3(entrada) == esperado


def test_id_fecha_extrae_la_fecha_del_id():
    assert migrar.id_fecha('P-20261201-101010-7') == '2026-12-01'
    assert migrar.id_fecha('basura') is None
    assert migrar.id_fecha(None) is None


def test_J_une_con_separador():
    assert migrar.J(['a', 1, 'b']) == 'a|1|b'


@pytest.mark.parametrize('malo', ['a|b', 'a\nb', 'a\rb', 'x$mig$y'])
def test_J_aborta_con_caracteres_reservados(malo):
    with pytest.raises(SystemExit):
        migrar.J([malo])
