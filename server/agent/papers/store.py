from langchain_chroma import Chroma
from langchain_cloudflare import CloudflareWorkersAIEmbeddings
from langchain_core.documents import Document
from typing import List
from contextlib import contextmanager
from dotenv import load_dotenv
import os
import sqlite3

load_dotenv()

DB_PATH = "../data/db.sqlite3"
PERSIST_DIR = "../data/chroma_db"
COLLECTION_NAME = "research_papers"

embeddings = CloudflareWorkersAIEmbeddings(
    account_id=os.environ.get("CLOUDFLARE_ACCOUNT_ID"),
    api_token=os.environ.get("CLOUDFLARE_API_KEY"),
    model_name="@cf/qwen/qwen3-embedding-0.6b"
)

vectorstore = Chroma(
    collection_name=COLLECTION_NAME,
    embedding_function=embeddings,
    persist_directory=PERSIST_DIR,
)

@contextmanager
def db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """CREATE TABLE IF NOT EXISTS papers (
            paper_id TEXT PRIMARY KEY,
            title TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )"""
    )
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()

def is_created(paper_id: str) -> bool:
    with db() as conn:
        row = conn.execute(
            "SELECT 1 FROM papers WHERE paper_id = ?", (paper_id,)
        ).fetchone()
        return row is not None

def mark_created(paper_id: str, title: str):
    with db() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO papers (paper_id, title) VALUES (?, ?)",
            (paper_id, title),
        )

def index_paper(paper_id: str, title: str, documents: List[Document]):
    for doc in documents:
        doc.metadata["paper_id"] = paper_id
        doc.metadata["title"] = title
    vectorstore.add_documents(documents)
    mark_created(paper_id, title)

def retrieve(paper_id: str, query: str, k: int=5):
    return vectorstore.similarity_search(query, k=k, filter={"paper_id": paper_id})
