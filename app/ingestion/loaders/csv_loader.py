from pathlib import Path
from langchain_core.documents import Document
from langchain_community.document_loaders import CSVLoader
from app.ingestion.loaders.base import BaseFileLoader

class CsvFileLoader(BaseFileLoader):
    def load(self, path: Path) -> list[Document]:
        docs = CSVLoader(file_path=str(path), encoding="utf-8").load()
        for doc in docs:
            doc.metadata["file_type"] = "csv"
        return docs
