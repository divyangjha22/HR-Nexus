
_WEB_DISCLAIMER = (
    "\n\n---\n"
    "*Note: This response includes external public web information because sufficient "
    "internal policy evidence was not found. Please validate with HR before treating "
    "this as official company policy.*"
)


def validate_and_format_output(
    answer,
    source_used: str,
    citations: list[dict]
) -> str:
    """
    Normalize and validate the final response.
    Supports string and list-based LLM responses.
    """

    if answer is None:
        text = ""

    elif isinstance(answer, str):
        text = answer.strip()

    elif isinstance(answer, list):
        parts = []

        for item in answer:
            if isinstance(item, str):
                parts.append(item)

            elif isinstance(item, dict):
                parts.append(item.get("text", ""))

            elif hasattr(item, "content"):
                content = item.content
                if isinstance(content, str):
                    parts.append(content)

        text = "\n".join(
            part.strip() for part in parts
            if isinstance(part, str) and part.strip()
        )

    elif hasattr(answer, "content"):
        content = answer.content
        text = content.strip() if isinstance(content, str) else str(content)

    else:
        text = str(answer).strip()

    if not text:
        text = "I couldn't generate a response. Please try again."

    # Add disclaimer when external web information is used.
    if (
        source_used == "web_search"
        and "validate with hr" not in text.lower()
        and "hr validation" not in text.lower()
    ):
        text += _WEB_DISCLAIMER

    return text
