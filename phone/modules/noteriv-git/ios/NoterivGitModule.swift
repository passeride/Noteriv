import ExpoModulesCore
import Foundation

@_silgen_name("noteriv_git_execute")
private func gitExecute(_ request: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>?
@_silgen_name("noteriv_git_free")
private func gitFree(_ response: UnsafeMutablePointer<CChar>)

public class NoterivGitModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NoterivGit")
    Events("onPluginShortcut")
    OnStartObserving("onPluginShortcut") {
      DispatchQueue.main.async {
        NoterivPluginKeys.listener = { [weak self] binding in
          self?.sendEvent("onPluginShortcut", ["binding": binding])
        }
      }
    }
    OnStopObserving("onPluginShortcut") {
      DispatchQueue.main.async {
        NoterivPluginKeys.listener = nil
        NoterivPluginKeys.bindings = []
      }
    }
    AsyncFunction("setPluginShortcuts") { (bindings: [String]) in
      NoterivPluginKeys.bindings = Set(bindings)
    }.runOnQueue(.main)
    Function("readProgress") { (id: String) -> String in
      let data = try JSONSerialization.data(withJSONObject: ["action": "progress", "dir": "", "progressId": id])
      return try executeGit(String(decoding: data, as: UTF8.self))
    }
    AsyncFunction("execute") { (request: String) -> String in
      let object = try JSONSerialization.jsonObject(with: Data(request.utf8)) as? [String: Any]
      guard let path = object?["dir"] as? String else { throw GitError.invalidPath }
      let dir = URL(fileURLWithPath: path).resolvingSymlinksInPath().path
      let roots = [FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0],
                   FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]]
      guard roots.contains(where: { dir.hasPrefix($0.resolvingSymlinksInPath().path + "/") }) else { throw GitError.invalidPath }
      return try executeGit(request)
    }
  }
}

private func executeGit(_ request: String) throws -> String {
  return try request.withCString { input in
    guard let output = gitExecute(input) else { throw GitError.executionFailed }
    defer { gitFree(output) }
    return String(cString: output)
  }
}
private enum GitError: Error { case invalidPath, executionFailed }
