from datetime import timedelta
from types import SimpleNamespace as NS

import pytest

from app.evidence import utcnow
from app.integrations.base import InvalidTarget
from app.integrations.kubernetes import KubernetesClusterProvider


def container(name="app", ready=True, restarts=0, waiting=None, last_reason=None, exit_code=None):
    return NS(
        name=name,
        ready=ready,
        restart_count=restarts,
        state=NS(waiting=NS(reason=waiting) if waiting else None),
        last_state=NS(terminated=NS(reason=last_reason, exit_code=exit_code, finished_at=None) if last_reason else None),
    )


def pod(name, *containers, phase="Running"):
    return NS(
        metadata=NS(name=name),
        spec=NS(node_name="node-1"),
        status=NS(phase=phase, start_time=None, container_statuses=list(containers)),
    )


class FakeCore:
    def __init__(self, pods_by_selector, logs="", events=()):
        self.pods_by_selector = pods_by_selector
        self.logs = logs
        self.events = events
        self.calls = []

    def list_namespaced_pod(self, namespace, label_selector):
        self.calls.append(label_selector)
        return NS(items=self.pods_by_selector.get(label_selector, []))

    def read_namespaced_pod_log(self, name, namespace, **kw):
        return self.logs

    def list_namespaced_event(self, namespace, field_selector):
        return NS(items=list(self.events))


class FakeApps:
    def __init__(self, rollout_age: timedelta, unavailable=0):
        self.rollout_age = rollout_age
        self.unavailable = unavailable

    def read_namespaced_deployment(self, name, namespace):
        return NS(
            metadata=NS(annotations={"deployment.kubernetes.io/revision": "7"}),
            spec=NS(
                replicas=3,
                selector=NS(match_labels={"app": name}),
                template=NS(spec=NS(containers=[NS(image=f"reg/{name}:2.0")])),
            ),
            status=NS(
                ready_replicas=3 - self.unavailable,
                updated_replicas=3,
                available_replicas=3 - self.unavailable,
                unavailable_replicas=self.unavailable,
                conditions=[],
            ),
        )

    def list_namespaced_replica_set(self, namespace, label_selector):
        return NS(items=[NS(metadata=NS(creation_timestamp=utcnow() - self.rollout_age))])


async def test_oomkilled_pod_is_anomalous_and_selector_fallback():
    core = FakeCore({"app=checkout": [pod("checkout-1", container(restarts=2, last_reason="OOMKilled", exit_code=137))]})
    k = KubernetesClusterProvider(core_api=core, apps_api=FakeApps(timedelta(days=1)))
    ev = await k.list_pods("checkout", "prod")
    assert core.calls == ["app.kubernetes.io/name=checkout", "app=checkout"]
    assert ev.signal == "anomalous"
    assert "OOMKilled" in ev.summary
    assert ev.data["selector"] == "app=checkout"


async def test_healthy_pods_are_normal():
    core = FakeCore({"app.kubernetes.io/name=api": [pod("api-1", container()), pod("api-2", container())]})
    ev = await KubernetesClusterProvider(core_api=core).list_pods("api", "prod")
    assert ev.signal == "normal"


async def test_recent_rollout_flagged():
    k = KubernetesClusterProvider(core_api=FakeCore({}), apps_api=FakeApps(timedelta(minutes=12)))
    ev = await k.deployment_status("api", "prod")
    assert ev.signal == "anomalous"
    assert ev.data["recent_rollout"] is True
    assert ev.data["images"] == ["reg/api:2.0"]


async def test_old_rollout_normal():
    k = KubernetesClusterProvider(core_api=FakeCore({}), apps_api=FakeApps(timedelta(days=2)))
    ev = await k.deployment_status("api", "prod")
    assert ev.signal == "normal"


async def test_logs_extract_error_lines():
    logs = "t1 INFO started\nt2 ERROR connection refused to db:5432\nt3 INFO ok"
    k = KubernetesClusterProvider(core_api=FakeCore({}, logs=logs))
    ev = await k.pod_logs("api-1", "prod", previous=True)
    assert ev.signal == "anomalous"
    assert ev.data["error_lines"] == ["t2 ERROR connection refused to db:5432"]


async def test_namespace_allowlist_enforced():
    k = KubernetesClusterProvider(core_api=FakeCore({}), allowed_namespaces=["prod"])
    with pytest.raises(InvalidTarget):
        await k.list_pods("api", "kube-system")
