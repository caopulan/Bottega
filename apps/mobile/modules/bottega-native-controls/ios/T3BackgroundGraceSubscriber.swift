import BackgroundTasks
import ExpoModulesCore
import UIKit

final class T3ThreadRefresh {
  static let shared = T3ThreadRefresh()
  static let changed = Notification.Name("T3ThreadRefreshChanged")
  private let identifier = (Bundle.main.bundleIdentifier ?? "") + ".thread-refresh"
  private let enabledKey = "t3.threadRefresh.enabled"
  private var pending: (id: String, task: BGTask)?
  var pendingId: String? { pending?.id }

  func register() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: .main) { task in
      self.schedule()
      guard self.pending == nil, UserDefaults.standard.bool(forKey: self.enabledKey) else {
        task.setTaskCompleted(success: true)
        return
      }
      let id = UUID().uuidString
      self.pending = (id, task)
      task.expirationHandler = {
        DispatchQueue.main.async { self.finish(id, success: false) }
      }
      NotificationCenter.default.post(name: Self.changed, object: nil)
    }
  }

  func setEnabled(_ enabled: Bool) {
    guard enabled != UserDefaults.standard.bool(forKey: enabledKey) else { return }
    UserDefaults.standard.set(enabled, forKey: enabledKey)
    if enabled {
      schedule()
    } else {
      BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier)
      if let id = pendingId { finish(id, success: true) }
    }
  }

  private func schedule() {
    guard UserDefaults.standard.bool(forKey: enabledKey) else { return }
    let request = BGAppRefreshTaskRequest(identifier: identifier)
    request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
    do {
      try BGTaskScheduler.shared.submit(request)
    } catch {
      NSLog("Bottega thread refresh could not be scheduled: %@", error.localizedDescription)
    }
  }

  func rescheduleAfterUse() { schedule() }

  func finish(_ id: String, success: Bool) {
    guard let work = pending, work.id == id else { return }
    pending = nil
    work.task.setTaskCompleted(success: success)
    NotificationCenter.default.post(name: Self.changed, object: nil)
  }
}

enum T3ForegroundLifecycle {
  static let willEnterForeground = Notification.Name("T3WillEnterForeground")
  static let graceExpiredKey = "graceExpired"
}

public final class T3BackgroundGraceSubscriber: ExpoAppDelegateSubscriber {
  private var task = UIBackgroundTaskIdentifier.invalid
  private var graceExpired = false

  public func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    T3ThreadRefresh.shared.register()
    return true
  }

  public func applicationDidEnterBackground(_ application: UIApplication) {
    T3ThreadRefresh.shared.rescheduleAfterUse()
    guard task == .invalid else { return }
    graceExpired = false
    task = application.beginBackgroundTask(withName: "Bottega Connection grace") { [weak self] in
      let finish = {
        self?.graceExpired = true
        self?.endTask(application)
      }
      if Thread.isMainThread {
        finish()
      } else {
        DispatchQueue.main.async(execute: finish)
      }
    }
  }

  public func applicationWillEnterForeground(_ application: UIApplication) {
    let expired = graceExpired
    graceExpired = false
    endTask(application)
    NotificationCenter.default.post(
      name: T3ForegroundLifecycle.willEnterForeground,
      object: nil,
      userInfo: [T3ForegroundLifecycle.graceExpiredKey: expired]
    )
  }

  public func applicationDidBecomeActive(_ application: UIApplication) {
    graceExpired = false
    endTask(application)
  }

  private func endTask(_ application: UIApplication) {
    guard task != .invalid else { return }
    application.endBackgroundTask(task)
    task = .invalid
  }
}
