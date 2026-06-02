// CCL 运行时监控 — 拦截关键函数，输出完整执行轨迹
// 用法: node ccl-debug.js  (正常使用CCL，退出后在 D:\CC项目\00\ccl-trace.log 查看报告)

var fs = require("fs");
var path = require("path");
var traceFile = path.join(__dirname, "ccl-trace.log");
var startTime = new Date();
var step = 0;

function log(category, message) {
  var ts = new Date().toISOString().slice(11, 23);
  var line = `[${ts}] [${++step}] [${category}] ${message}`;
  fs.appendFileSync(traceFile, line + "\n");
  // 也输出到 stderr 方便实时看
  process.stderr.write("\x1b[36m" + line + "\x1b[0m\n");
}

// 清空旧日志
fs.writeFileSync(traceFile, `=== CCL Trace ${startTime.toISOString()} ===\n`);

// 拦截 require 来捕获模块加载
var Module = require("module");
var origRequire = Module.prototype.require;
Module.prototype.require = function (id) {
  var exports = origRequire.apply(this, arguments);
  if (id === "child_process") {
    var origSpawn = exports.spawn;
    var origSpawnSync = exports.spawnSync;
    var origExec = exports.exec;
    exports.spawn = function () {
      log("SPAWN", "cmd=" + arguments[0] + " args=" + JSON.stringify(arguments[1]));
      return origSpawn.apply(this, arguments);
    };
    exports.spawnSync = function () {
      log("SPAWN_SYNC", "cmd=" + arguments[0] + " args=" + JSON.stringify(arguments[1]));
      if (arguments[1] && arguments[1].cwd) log("SPAWN_SYNC", "  cwd=" + arguments[1].cwd);
      return origSpawnSync.apply(this, arguments);
    };
    exports.exec = function (cmd, opts, cb) {
      log("EXEC", "cmd=" + cmd);
      return origExec.apply(this, arguments);
    };
  }
  if (id === "fs") {
    var fns = ["readFileSync", "writeFileSync", "existsSync", "renameSync", "readdirSync", "statSync"];
    fns.forEach(function (fn) {
      var orig = exports[fn];
      exports[fn] = function () {
        var shortPath = (arguments[0] || "").replace(/.*[\\\/]\.claude[\\\/]/, "~/.claude/");
        log("FS:" + fn, shortPath);
        return orig.apply(this, arguments);
      };
    });
  }
  return exports;
};

// 加载原版CCL
log("INIT", "Starting CCL with instrumentation...");
log("INIT", "Trace file: " + traceFile);

// 在加载CCL之前，拦截 process.exit 来写总结
var origExit = process.exit;
process.exit = function (code) {
  log("EXIT", "CCL exiting with code " + (code ?? "?"));
  var endTime = new Date();
  var elapsed = ((endTime - startTime) / 1000).toFixed(1);
  log("SUMMARY", "Total steps: " + step + " | Duration: " + elapsed + "s");
  fs.appendFileSync(traceFile, "\n=== End " + endTime.toISOString() + " ===\n");
  origExit.apply(process, arguments);
};

// 拦截未捕获异常
process.on("uncaughtException", function (err) {
  log("ERROR", err.message + "\n" + (err.stack || ""));
});

require("./ccl-launcher.js");
