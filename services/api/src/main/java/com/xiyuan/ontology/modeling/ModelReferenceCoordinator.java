package com.xiyuan.ontology.modeling;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Supplier;

/** Lock order: reference coordinator, domain directory, model/fact storage. */
public final class ModelReferenceCoordinator {
	private static final ConcurrentHashMap<String, ReentrantReadWriteLock> LOCKS = new ConcurrentHashMap<>();
	private ModelReferenceCoordinator() { }
	public static <T> T read(String workspace, Supplier<T> action) { return run(workspace, action, false); }
	public static <T> T write(String workspace, Supplier<T> action) { return run(workspace, action, true); }
	private static <T> T run(String workspace, Supplier<T> action, boolean write) {
		var coordinator = LOCKS.computeIfAbsent(workspace, ignored -> new ReentrantReadWriteLock(true));
		var lock = write ? coordinator.writeLock() : coordinator.readLock();
		lock.lock();
		try { return action.get(); } finally { lock.unlock(); }
	}
}
