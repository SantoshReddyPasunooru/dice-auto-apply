import pytest

from gmail_inbox import GoogleGmailReader, ProviderError


class Request:
    def __init__(self, result):
        self.result = result

    def execute(self):
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


class HttpFailure(Exception):
    def __init__(self, status):
        self.resp = type("Response", (), {"status": status})()


class Users:
    def __init__(self):
        self.profile = {"emailAddress": "client@example.test", "historyId": "100"}
        self.message_pages = [{"messages": [{"id": "m1"}], "nextPageToken": "next"}, {"messages": [{"id": "m2"}]}]
        self.history_result = {"history": [
            {"messagesAdded": [{"message": {"id": "m1"}}]},
            {"labelsAdded": [{"message": {"id": "m2"}}]},
            {"messagesDeleted": [{"message": {"id": "m3"}}]},
        ], "nextPageToken": "again"}
        self.message = {"id": "m1", "threadId": "t1"}
        self.last_args = {}

    def getProfile(self, **kwargs):
        return Request(self.profile)

    def messages(self):
        return self

    def history(self):
        return self

    def list(self, **kwargs):
        self.last_args = kwargs
        if "startHistoryId" in kwargs:
            return Request(self.history_result)
        return Request(self.message_pages[1 if kwargs.get("pageToken") else 0])

    def get(self, **kwargs):
        self.last_args = kwargs
        return Request(self.message)


class Service:
    def __init__(self):
        self.user = Users()

    def users(self):
        return self.user


def test_google_reader_maps_pages_and_read_only_calls():
    service = Service()
    reader = GoogleGmailReader(service)
    assert reader.get_account() == "client@example.test"
    assert reader.current_history_id() == "100"
    assert reader.list_initial(None, 1).items == ("m1",)
    assert reader.list_initial("next", 1).items == ("m2",)
    changes = reader.list_history("100", None, 10)
    assert [(item.kind, item.message_id) for item in changes.items] == [
        ("upsert", "m1"), ("upsert", "m2"), ("delete", "m3")]
    assert changes.next_page == "again"
    assert reader.get_message("m1")["threadId"] == "t1"
    assert service.user.last_args == {"userId": "me", "id": "m1", "format": "metadata"}


def test_google_reader_redacts_http_failure_and_maps_status():
    service = Service()
    reader = GoogleGmailReader(service)
    service.user.history_result = HttpFailure(429)
    with pytest.raises(ProviderError, match="rate_limit"):
        reader.list_history("100", None, 10)
    service.user.history_result = HttpFailure(404)
    with pytest.raises(ProviderError, match="history_expired"):
        reader.list_history("100", None, 10)
    service.user.message = HttpFailure(404)
    with pytest.raises(ProviderError, match="message_missing"):
        reader.get_message("m1")
