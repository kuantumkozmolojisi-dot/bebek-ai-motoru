import json
import tempfile
import unittest
from pathlib import Path

from data_utils import load_documents, split_documents


class DatasetSplitTests(unittest.TestCase):
    def test_split_is_deterministic_and_disjoint(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "wiki.jsonl"
            docs = [f"Belge {index} hakkında yeterli metin." for index in range(100)]
            path.write_text(
                "".join(json.dumps({"text": doc}, ensure_ascii=False) + "\n" for doc in docs),
                encoding="utf-8",
            )
            loaded = load_documents(path)
            train_a, val_a = split_documents(loaded, seed=42)
            train_b, val_b = split_documents(loaded, seed=42)
            self.assertEqual(train_a, train_b)
            self.assertEqual(val_a, val_b)
            self.assertFalse(set(train_a) & set(val_a))
            self.assertEqual(len(train_a) + len(val_a), len(docs))
            self.assertGreaterEqual(len(val_a), 1)

    def test_loads_csv_text_and_title_columns(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "wiki.csv"
            path.write_text("title,text\\nBaşlık,İçerik metni\\nİkinci,İkinci metin\\n", encoding="utf-8")
            loaded = load_documents(path)
            self.assertEqual(len(loaded), 2)
            self.assertIn("Başlık", loaded[0])
            self.assertIn("İçerik metni", loaded[0])

    def test_rejects_single_document(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "one.jsonl"
            path.write_text(json.dumps({"text": "tek belge"}, ensure_ascii=False), encoding="utf-8")
            with self.assertRaises(ValueError):
                load_documents(path)


if __name__ == "__main__":
    unittest.main()
