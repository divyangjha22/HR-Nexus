from pathlib import Path
from docx import Document as DocxDocument
from langchain_core.documents import Document
from app.ingestion.loaders.base import BaseFileLoader

class DocxLoader(BaseFileLoader):
    def load(self, path: Path) -> list[Document]:
        doc = DocxDocument(str(path))
        text = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        return [Document(page_content=text, metadata={"source": str(path), "file_type": "docx"})]
    