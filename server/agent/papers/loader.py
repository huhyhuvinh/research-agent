import logging
from typing import Any

import requests
from docling.chunking import BaseChunk
from docling.datamodel.base_models import InputFormat
from docling.datamodel.document import DoclingDocument
from docling.datamodel.pipeline_options import PdfPipelineOptions
from docling.document_converter import DocumentConverter, PdfFormatOption
from langchain_core.documents import Document
from langchain_docling.loader import BaseMetaExtractor, DoclingLoader

logger = logging.getLogger(__name__)


class CustomMetaExtractor(BaseMetaExtractor):
    def extract_chunk_meta(self, file_path: str, chunk: BaseChunk) -> dict[str, Any]:
        meta = chunk.meta

        page_no = None
        if meta.doc_items and meta.doc_items[0].prov:
            page_no = meta.doc_items[0].prov[0].page_no

        return {
            "source": file_path,
            "page_no": page_no,
            "headings": meta.headings[0] if meta.headings else "",
        }

    def extract_dl_doc_meta(self, file_path: str, dl_doc: DoclingDocument) -> dict[str, Any]:
        return {"source": file_path}


def is_pdf_accessible(url: str, timeout: int = 10) -> bool:
    try:
        response = requests.head(url, timeout=timeout, allow_redirects=True)
    except requests.RequestException as e:
        logger.warning("HEAD request failed for %s: %s", url, e)
        return False

    if response.status_code in (405, 501):
        return True

    if response.status_code >= 400:
        logger.warning("%s returned status %s", url, response.status_code)
        return False

    return True


def load_pdf(
    file_path: str,
    do_formula_enrichment: bool = True,
    do_ocr: bool = False
) -> list[Document]:
    try:
        pipeline_options = PdfPipelineOptions()
        pipeline_options.do_formula_enrichment = do_formula_enrichment
        pipeline_options.do_ocr = do_ocr

        converter = DocumentConverter(
            format_options={
                InputFormat.PDF: PdfFormatOption(pipeline_options=pipeline_options)
            }
        )

        loader = DoclingLoader(
            file_path=file_path,
            converter=converter,
            meta_extractor=CustomMetaExtractor(),
        )
        documents = loader.load()

        if not documents:
            logger.warning("Cannot parse any content from %s", file_path)

        return documents

    except Exception as e:
        logger.warning("Failed to load %s: %s", file_path, e)
        return []


def load_pdfs(file_paths: list[str], **kwargs) -> list[Document]:
    all_documents: list[Document] = []
    for path in file_paths:
        all_documents.extend(load_pdf(path, **kwargs))
    return all_documents
