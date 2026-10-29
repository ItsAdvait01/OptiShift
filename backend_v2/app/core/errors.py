"""Application-level errors mapped to stable HTTP responses."""


class ResourceNotFound(Exception):
    pass


class ResourceConflict(Exception):
    pass


class InvalidReference(Exception):
    pass
