// The plugin's test harness. `dotnet run --project tests` runs the tests; other commands:
//   preview <folder>              draws sample key and dial faces as PNGs with the SDK's renderer
//   icon <svg> <png>              draws the plugin icon (256 px, the art in the middle 192 px)
//   live <connection folder>      connects to a running ShowSteward and presses a few things
using System.Reflection;
using Loupedeck.ShowStewardPlugin.Tests;

var pluginApiDir = Assembly.GetExecutingAssembly().GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "PluginApiDir")?.Value ?? "";
AppDomain.CurrentDomain.AssemblyResolve += (_, e) =>
{
    var file = Path.Combine(pluginApiDir, new AssemblyName(e.Name).Name + ".dll");
    return File.Exists(file) ? Assembly.LoadFrom(file) : null;
};

return args.FirstOrDefault() switch
{
    "preview" => Tools.Preview(args[1]),
    "icon" => Tools.Icon(args[1], args[2]),
    "live" => await Tools.Live(args[1]),
    _ => Tests.RunAll(),
};
