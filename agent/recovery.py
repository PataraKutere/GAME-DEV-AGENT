def has_verified_build(runs, artifacts, current_id, since):
    """Only count nonexpired verified artifacts from earlier scheduled runs."""
    return any(
        artifact.get("name") == "verified-game-build" and artifact.get("expired") is False
        for run in runs
        if run.get("id") != current_id and run.get("event") == "schedule"
        and run.get("created_at", "") >= since
        for artifact in artifacts.get(run["id"], [])
    )
