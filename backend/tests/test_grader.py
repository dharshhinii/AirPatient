from app.services.grader import compute_deterministic_breakdown


def test_deterministic_scoring_deduplicates_and_handles_empty_required() -> None:
    rubric = {
        "required_exams": ["vitals", "abdomen_palpation"],
        "required_investigations": [],
        "weights": {"clinical_examination": 20, "investigation_selection": 15},
    }
    investigations_json = {
        "CT_Brain": {"appropriate": False, "cost_tier": "high"},
    }
    events = [
        {"event_type": "vitals_requested", "item_key": "vitals"},
        {"event_type": "vitals_requested", "item_key": "vitals"},  # repeat click
        {"event_type": "physical_exam_requested", "item_key": "abdomen_palpation"},
        {"event_type": "investigation_ordered", "item_key": "CT_Brain"},
        {"event_type": "investigation_ordered", "item_key": "CT_Brain"},  # repeat click
    ]
    res = compute_deterministic_breakdown(events, rubric, investigations_json)
    assert res["clinical_examination"] == 100.0
    # Empty required_investigations baseline 100 minus ONE high-cost penalty (25) = 75.0
    assert res["investigation_selection"] == 75.0
