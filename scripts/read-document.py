"""Convert a selected local PDF or DOCX into UTF-8 Markdown."""

from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile

try:
    from markitdown import FileConversionException, MarkItDown, MissingDependencyException, StreamInfo
except ImportError:
    sys.exit(20)

source = Path(sys.argv[1])
try:
    if source.suffix.lower() == ".pdf":
        with source.open("rb") as stream:
            if b"%PDF-" not in stream.read(1024):
                sys.exit(21)
    elif source.suffix.lower() == ".docx":
        with ZipFile(source) as archive:
            info = archive.infolist()
            if (
                "word/document.xml" not in archive.namelist()
                or len(info) > 10000
                or sum(member.file_size for member in info) > 64 * 1024**2
            ):
                sys.exit(21)
    else:
        sys.exit(21)

    converter = MarkItDown(enable_plugins=False)
    try:
        result = converter.convert_local(source)
    except FileConversionException:
        if source.suffix.lower() != ".docx":
            raise
        import mammoth

        # Keep reading Word files that Mammoth accepts before MarkItDown's DOCX preprocessing.
        with source.open("rb") as stream:
            html = mammoth.convert_to_html(stream, external_file_access=False).value
        result = converter.convert_stream(
            BytesIO(html.encode("utf-8")),
            stream_info=StreamInfo(extension=".html", mimetype="text/html"),
        )
    text = result.markdown.strip()
except MissingDependencyException:
    sys.exit(20)
except Exception:
    sys.exit(21)

limit = int(sys.argv[2])
if len(text) > limit:
    sys.exit(22)
sys.stdout.write(text)
