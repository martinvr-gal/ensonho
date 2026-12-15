PLAN_LIMITS = {
    "free": {"agents": 0, "promotions": 0, "mega_promotions": 0},
    "benzaiten": {"agents": 3, "promotions": 3, "mega_promotions": 0},
    "daikokuten": {"agents": 10, "promotions": 10, "mega_promotions": 1},
}


def subscription_summary(plan: str, extra_agents: int, extra_mega_promotions: int) -> dict:
    base = PLAN_LIMITS[plan]
    return {
        "plan": plan,
        "extra_agents": extra_agents,
        "extra_mega_promotions": extra_mega_promotions,
        "agent_limit": base["agents"] + extra_agents,
        "promotion_limit": base["promotions"],
        "mega_promotion_limit": base["mega_promotions"] + extra_mega_promotions,
    }
