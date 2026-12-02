"""Extract PDF pages in order, using OCR for pages without a usable text layer."""
import json
import pathlib
import os
import subprocess
import sys
import tempfile


def extract(pdf):
    with tempfile.TemporaryDirectory() as folder:
        source = pathlib.Path(folder, "source.pdf")
        source.write_bytes(pdf)
        # Limit files created by the parsers even for a compressed or malformed PDF.
        if os.name == "posix":
            import resource
            resource.setrlimit(resource.RLIMIT_FSIZE, (32 << 20, 32 << 20))
        output = pathlib.Path(folder, "pages.txt")
        subprocess.run(["pdftotext", "-l", "301", "-enc", "UTF-8", source, output], check=True, timeout=90)
        if output.stat().st_size > 4_000_000:
            raise ValueError("请将研报拆分为较小的 PDF 后导入。")
        text = output.read_bytes()
        pages = text.decode().removesuffix("\f").split("\f")
        if len(pages) > 300:
            raise ValueError("请将研报拆分为较小的 PDF 后导入。")
        languages = None
        for i, page in enumerate(pages, start=1):
            if sum(c.isalnum() for c in page) >= 60:
                continue
            image = pathlib.Path(folder, "page")
            subprocess.run(["pdftoppm", "-f", str(i), "-l", str(i), "-r", "150",
                            "-scale-to", "2200", "-singlefile", "-png", source, image], check=True, timeout=60)
            if languages is None:
                available = subprocess.check_output(["tesseract", "--list-langs"], text=True).splitlines()
                languages = "+".join(lang for lang in ("chi_sim", "eng") if lang in available)
                if not languages:
                    raise ValueError("请安装 Tesseract 中文或英文识别语言包。")
            ocr = subprocess.check_output(["tesseract", str(image) + ".png", "stdout", "-l", languages], timeout=90)
            pages[i-1] = max((page, ocr.decode()), key=lambda s: sum(c.isalnum() for c in s))
        if sum(c.isalnum() for p in pages for c in p) < 80:
            raise ValueError("未识别到足够正文，请检查 PDF 或重新导出。")
        return [" ".join(page.split()) for page in pages]


if __name__ == "__main__":
    try:
        print(json.dumps(extract(sys.stdin.buffer.read()), ensure_ascii=False))
    except FileNotFoundError as exc:
        sys.exit("缺少 PDF 解析工具 " + str(exc.filename))
    except ValueError as exc:
        sys.exit(str(exc))
