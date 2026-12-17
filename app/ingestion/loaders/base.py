from abc import ABC, abstractmethod
from pathlib import Path
from langchain_core.documents import Document

class BaseFileLoader(ABC):
    @abstractmethod
    def load(self, path: Path) -> list[Document]:
        raise NotImplementedError
