import unittest
from service_segments import suggest

class ServiceSegmentsTest(unittest.TestCase):
    def test_order_and_boundaries(self):
        cues = [
            {"start": 5, "end": 9, "text": "찬양을 함께 드리겠습니다."},
            {"start": 40, "end": 45, "text": "대표기도를 드리겠습니다."},
            {"start": 65, "end": 70, "text": "성경을 봉독하겠습니다."},
            {"start": 85, "end": 90, "text": "오늘의 말씀을 함께 나누겠습니다."},
            {"start": 1500, "end": 1505, "text": "함께 기도하겠습니다."},
            {"start": 1550, "end": 1555, "text": "축도로 마치겠습니다."},
        ]
        result = suggest(cues, 1560)
        self.assertTrue(all(len(result[k]) == 1 for k in result))
        self.assertEqual(result["sermon"][0]["start"], 83)
        self.assertEqual(result["sermon"][0]["end"], 1499)
    def test_multiple_sentences_in_one_segment(self):
        result = suggest([{"start": 0, "end": 12, "text": "대표기도를 드리겠습니다. 오늘의 말씀을 함께 나누겠습니다. 축도로 마치겠습니다."}], 12)
        self.assertTrue(result["prayer"] and result["sermon"] and result["benediction"])
        self.assertLess(result["prayer"][0]["start"], result["sermon"][0]["start"])
    def test_no_evidence(self):
        self.assertTrue(all(not v for v in suggest([{"start": 0, "end": 4, "text": "안녕하세요"}], 10).values()))
    def test_multiple_sections(self):
        result = suggest([{"start": 0, "end": 2, "text": "찬양을 함께 드립니다"},
                          {"start": 10, "end": 12, "text": "대표기도를 드립니다"},
                          {"start": 20, "end": 22, "text": "찬양을 함께 드립니다"}], 30)
        self.assertEqual(len(result["praise"]), 2)

if __name__ == "__main__":
    unittest.main()
