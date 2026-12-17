from pathlib import Path
from langchain_core.documents import Document
from app.ingestion.loaders.base import BaseFileLoader

class ExcelFileLoader(BaseFileLoader):
    def load(self, path: Path) -> list[Document]:
        # Requires: openpyxl (pip install openpyxl)
        import openpyxl

        wb = openpyxl.load_workbook(str(path), data_only=True)
        docs: list[Document] = []

        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            rows = []
            for row in ws.iter_rows(values_only=True):
                values = [str(v).strip() for v in row if v is not None]
                if values:
                    rows.append(" | ".join(values))

            if rows:
                docs.append(
                    Document(
                        page_content="\n".join(rows),
                        metadata={
                            "source": str(path),
                            "sheet_name": sheet_name,
                            "file_type": "xlsx",
                        },
                    )
                )
        return docs
