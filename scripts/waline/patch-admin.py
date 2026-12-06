#!/usr/bin/env python3
"""Apply the Nanami SQLite deployment's fixes to pinned Waline admin 0.36.2.

Always patch the original dependency bundle, never an already patched asset.
Exact version and single-match guards deliberately reject upstream drift.
"""
import argparse
from pathlib import Path

REVISION = "nanami-feedback-1"
VERSION_MARKER = '"%c @waline/admin %c v0.36.2"'


def patch_bundle(source: str) -> str:
    if VERSION_MARKER not in source:
        raise ValueError("Expected @waline/admin 0.36.2; review patch before upgrading")
    changes = [
        (
            '\t\t\t\t\tlabel: a,\n\t\t\t\t\temail: s\n\t\t\t\t});\n\t\t\t} catch (e) {\n\t\t\t\talert(e);',
            '\t\t\t\t\tlabel: a,\n\t\t\t\t\temail: s\n\t\t\t\t});\n\t\t\t\talert("资料已保存。");\n\t\t\t} catch (e) {\n\t\t\t\talert("资料保存失败：" + (e?.message || String(e)) + "。请检查后重试。");',
        ),
        (
            '\t\t!n || !r ? alert(o("please input password")) : n === r ? (t(!0), await ts({ password: n }), t(!1)) : alert(o("passwords don\'t match"));',
            '\t\tif (!n || !r) return alert(o("please input password"));\n'
            '\t\tif (n !== r) return alert(o("passwords don\'t match"));\n'
            '\t\tconst form = e.currentTarget;\n'
            '\t\tt(!0);\n'
            '\t\ttry {\n'
            '\t\t\tawait ts({ password: n });\n'
            '\t\t\tform.reset();\n'
            '\t\t\talert("密码已更新，请妥善保存新密码。");\n'
            '\t\t} catch (error) {\n'
            '\t\t\talert("密码更新失败：" + (error?.message || String(error)) + "。请检查后重试。");\n'
            '\t\t} finally {\n'
            '\t\t\tt(!1);\n'
            '\t\t}',
        ),
        (
            'n?.type && (!n.storage || n.storage === "leancloud")',
            'n?.type && n.storage === "leancloud"',
        ),
    ]
    for before, after in changes:
        count = source.count(before)
        if count != 1:
            raise ValueError(f"Patch guard failed: expected one match, found {count}")
        source = source.replace(before, after, 1)
    return f"/* Nanami admin patch: {REVISION}; SQLite deployment. */\n" + source


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    patched = patch_bundle(args.source.read_text(encoding="utf-8"))
    args.destination.write_text(patched, encoding="utf-8", newline="\n")
    print(f"Patched @waline/admin 0.36.2: {REVISION}")


if __name__ == "__main__":
    main()
