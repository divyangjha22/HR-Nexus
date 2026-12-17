from pathlib import Path
from langchain_core.documents import Document
from langchain_community.document_loaders import PyPDFLoader
from app.ingestion.loaders.base import BaseFileLoader

class PDFLoader(BaseFileLoader):
    def load(self, path: Path) -> list[Document]:
        return PyPDFLoader(str(path)).load()
