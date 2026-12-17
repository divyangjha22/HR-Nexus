from pathlib import Path
from langchain_core.documents import Document
from langchain_community.document_loaders import TextLoader
from app.ingestion.loaders.base import BaseFileLoader

class MarkdownLoader(BaseFileLoader):
    def load(self, path: Path) -> list[Document]:
        docs = TextLoader(str(path), encoding="utf-8").load()
        for doc in docs:
            doc.metadata["file_type"] = "md"
        return docs
