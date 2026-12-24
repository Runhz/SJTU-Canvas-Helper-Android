"""Shared paths and catalog helpers for the written course guides."""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DOCS = ROOT / 'cloud-server/seed_data/course_docs'
COURSES = dict(net='计算机网络', math='概率论与数理统计', os='操作系统', ml='机器学习', ctrl='自动控制原理')

def output(path, data):
    text = json.dumps(data, ensure_ascii=False, indent=2) + '\n'
    path.write_text(text, encoding='utf8')
    assert json.loads(path.read_text(encoding='utf8')) == data and '�' not in text

