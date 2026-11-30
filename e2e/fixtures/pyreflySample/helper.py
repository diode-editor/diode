class Base:
    def run(self) -> None: ...


class Child(Base):
    def run(self) -> None: ...


def greet(name: str) -> str:
    """Return a greeting for name."""
    return "hi " + name
