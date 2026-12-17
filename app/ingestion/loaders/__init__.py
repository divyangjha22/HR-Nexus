from pathlib import Path
from langchain_core.documents import Document
from app.ingestion.loaders.base import BaseFileLoader
from app.ingestion.loaders.pdf_loader import PDFLoader
from app.ingestion.loaders.docx_loader import DocxLoader
from app.ingestion.loaders.md_loader import MarkdownLoader
from app.ingestion.loaders.txt_loader import TxtLoader
from app.ingestion.loaders.csv_loader import CsvFileLoader
from app.ingestion.loaders.xlsx_loader import ExcelFileLoader

LOADER_REGISTRY: dict[str, BaseFileLoader] = {
    ".pdf": PDFLoader(),
    ".docx": DocxLoader(),
    ".md": MarkdownLoader(),
    ".txt": TxtLoader(),
    ".csv": CsvFileLoader(),
    ".xlsx": ExcelFileLoader(),
}

SUPPORTED = set(LOADER_REGISTRY.keys())

def load_file(path: Path) -> list[Document]:
    suffix = path.suffix.lower()
    loader = LOADER_REGISTRY.get(suffix)
    if loader is None:
        raise ValueError(f"Unsupported file type: {suffix}. Supported: {', '.join(sorted(SUPPORTED))}")
    return loader.load(path)
