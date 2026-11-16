"""章节同步：快照里已不存在的章节要被清掉。

采集规则改对之后，之前抓错的章节（比如把整站导航当章节）不该永久挂在课程上。
"""

from __future__ import annotations

from app.models.entities import Chapter, Course, Site
from tests.test_note_capture import capture_sample_course, create_plugin_token


def _chapters(client, token: str, chapter_ids: list[str]) -> None:
    response = client.post(
        "/api/v1/capture/course-snapshot",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "adapter_id": "huawei-devlopment-video",
            "site_url": "https://developer.huawei.com/consumer/cn/training/course/1",
            "external_course_id": "huawei-course-1",
            "course_title": "华为开发学习视频",
            "chapters": [{"external_chapter_id": chapter_id, "title": f"章节 {chapter_id}"} for chapter_id in chapter_ids],
        },
    )
    assert response.status_code == 200


def test_stale_chapters_are_removed_on_next_snapshot(client, auth_headers, session_factory):
    token = create_plugin_token(client, auth_headers)
    _chapters(client, token, ["c1", "c2", "c3", "c4"])

    db = session_factory()
    try:
        course = db.query(Course).filter(Course.external_course_id == "huawei-course-1").first()
        assert course is not None
        assert db.query(Chapter).filter(Chapter.course_id == course.id).count() == 4
    finally:
        db.close()

    # 规则改对后重新采集：只剩两个真正的章节
    _chapters(client, token, ["c1", "c2"])

    db = session_factory()
    try:
        course = db.query(Course).filter(Course.external_course_id == "huawei-course-1").first()
        assert course is not None
        titles = [chapter.title for chapter in db.query(Chapter).filter(Chapter.course_id == course.id).all()]
        assert sorted(titles) == ["章节 c1", "章节 c2"]
    finally:
        db.close()


def test_chapters_are_not_removed_when_snapshot_keeps_them(client, auth_headers, session_factory):
    token = create_plugin_token(client, auth_headers)
    _chapters(client, token, ["c1", "c2"])
    _chapters(client, token, ["c1", "c2", "c3"])

    db = session_factory()
    try:
        course = db.query(Course).filter(Course.external_course_id == "huawei-course-1").first()
        assert course is not None
        assert db.query(Chapter).filter(Chapter.course_id == course.id).count() == 3
    finally:
        db.close()


def test_pruning_does_not_touch_other_courses(client, auth_headers, session_factory):
    token = create_plugin_token(client, auth_headers)
    capture_sample_course(client, token)
    _chapters(client, token, ["c1"])

    db = session_factory()
    try:
        site = db.query(Site).filter(Site.adapter_id == "huawei-devlopment-video").first()
        assert site is not None
        other = db.query(Course).filter(Course.site_id != site.id).first()
        assert other is not None
        before = db.query(Chapter).filter(Chapter.course_id == other.id).count()
    finally:
        db.close()

    _chapters(client, token, [])

    db = session_factory()
    try:
        other = db.query(Course).filter(Course.external_course_id == "course-1").first()
        assert other is not None
        assert db.query(Chapter).filter(Chapter.course_id == other.id).count() == before
    finally:
        db.close()
