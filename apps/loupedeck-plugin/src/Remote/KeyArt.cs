// Draws a Face as an SVG picture in the app's style: the web deck's keys (docs/v2/mockups/deck.html,
// .key-btn) on ShowSteward's dark colours (packages/ui/src/tokens/tokens.css), with the app's own line
// icons. The plugin turns it into the key's image at the device's size with the SDK's BitmapBuilder.
namespace Loupedeck.ShowStewardPlugin.Remote;

using System.Globalization;
using System.Security;
using System.Text;

public static class KeyArt
{
    /// <summary>Pictures are drawn on an 80 by 80 grid, a Loupedeck Live key's size, and scaled to the device's.</summary>
    public const int Size = 80;

    /// <summary>The width text may take: the key less a margin each side.</summary>
    public const double TextWidth = Size - 8;

    private const string Font = "Segoe UI, Helvetica Neue, Helvetica, Arial, sans-serif";

    // tokens.css, dark theme. The "soft" fills are the token colour at the mock-up's tint over --bg-3.
    private static readonly Colours NormalColours = new("#26222d", "#463f52", "#ece8f1", "#ece8f1", "#b4adbf");
    private static readonly Colours LitColours = new("#442a3e", "#ff5fa8", "#ff5fa8", "#ff5fa8", "#ffc2dd");
    private static readonly Colours DimColours = new("#16131a", "#332e3c", "#8f899b", "#b4adbf", "#8f899b");
    private static readonly Colours WarnColours = new("#43372f", "#f2b84b", "#f2b84b", "#f2b84b", "#ece8f1");
    private static readonly Colours BadColours = new("#442c36", "#ff6b6b", "#ff6b6b", "#ff6b6b", "#ece8f1");
    private static readonly Colours GoodColours = new("#2d393a", "#5fd38d", "#5fd38d", "#5fd38d", "#ece8f1");

    public static string Svg(Face face, int pixels = Size)
    {
        var c = face.Style switch
        {
            FaceStyle.Lit => LitColours,
            FaceStyle.Dim => DimColours,
            FaceStyle.Warn => WarnColours,
            FaceStyle.Bad => BadColours,
            FaceStyle.Good => GoodColours,
            _ => NormalColours,
        };

        var svg = new StringBuilder();
        svg.Append(CultureInfo.InvariantCulture, $"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {Size} {Size}\" width=\"{pixels}\" height=\"{pixels}\">");
        svg.Append(CultureInfo.InvariantCulture, $"<rect x=\"1\" y=\"1\" width=\"{Size - 2}\" height=\"{Size - 2}\" rx=\"11\" fill=\"{c.Fill}\" stroke=\"{c.Edge}\" stroke-width=\"1.5\"/>");

        if (face.Big is not null)
        {
            // A count or a level: the title on top, the number large, the smaller line below.
            var (title, titleSize) = Fit(face.Title, 1, 12, 10);
            Text(svg, title, 17, titleSize, 12, c.Title, 600);
            var bigSize = 26;
            while (bigSize > 12 && Measure(face.Big, bigSize) > TextWidth)
            {
                bigSize -= 2;
            }

            Text(svg, [face.Big], 46 + (bigSize / 3.0), bigSize, bigSize, c.Icon, 700);
            if (face.Bar is { } level)
            {
                // The icon says what it is the volume of (the headphones have a dial of their own), and the bar how far it is up.
                const int iconSize = 13;
                const double left = 7 + iconSize + 4;
                const double full = Size - 8 - left;
                Icon(svg, face.Icon, 7, 61, iconSize, c.Icon);
                svg.Append(CultureInfo.InvariantCulture, $"<rect x=\"{left}\" y=\"65\" width=\"{full}\" height=\"5\" rx=\"2.5\" fill=\"{c.Edge}\" fill-opacity=\"0.45\"/>");
                var width = full * Math.Clamp(level, 0, 100) / 100;
                if (width >= 1)
                {
                    svg.Append(CultureInfo.InvariantCulture, $"<rect x=\"{left}\" y=\"65\" width=\"{width:0.##}\" height=\"5\" rx=\"2.5\" fill=\"{c.Icon}\"/>");
                }
            }
            else if (face.Sub is not null)
            {
                Text(svg, Fit(face.Sub, 1, 10, 9).Lines, 71, 10, 11, c.Sub, 600);
            }
        }
        else
        {
            // An icon, the title (one or two lines; smaller type before it is cut) and a smaller line.
            var (title, titleSize) = Fit(face.Title, 2, 12, 10, face.Sub is null ? 3 : 2);
            var sub = face.Sub is null ? [] : Fit(face.Sub, title.Count == 1 ? 2 : 1, 10, 9).Lines;
            var lineHeight = titleSize + 1;
            var textHeight = (title.Count * lineHeight) + (sub.Count * 11);
            var iconSize = textHeight > 30 ? 20 : 26;
            var top = Math.Max(5, (Size - iconSize - 6 - textHeight) / 2.0);
            Icon(svg, face.Icon, (Size - iconSize) / 2.0, top, iconSize, c.Icon);
            var y = top + iconSize + 4 + titleSize;
            Text(svg, title, y, titleSize, lineHeight, c.Title, 600);
            Text(svg, sub, y + (title.Count * lineHeight) - 1, 10, 11, c.Sub, 600);
        }

        svg.Append("</svg>");
        return svg.ToString();
    }

    /// <summary>One of the app's icons at a position and size; an unknown name draws the "grid" icon.</summary>
    public static void Icon(StringBuilder svg, string name, double x, double y, double size, string colour)
    {
        var shapes = Icons.Shapes.GetValueOrDefault(name) ?? Icons.Shapes["grid"];
        var scale = size / 24.0;
        svg.Append(CultureInfo.InvariantCulture, $"<g transform=\"translate({x:0.##} {y:0.##}) scale({scale:0.####})\" fill=\"none\" stroke=\"{colour}\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\">");
        svg.Append(shapes);
        svg.Append("</g>");
    }

    /// <summary>
    /// Text at the largest size from <paramref name="largest"/> down to <paramref name="smallest"/> that
    /// fits in <paramref name="maxLines"/> lines (or <paramref name="maxLinesSmall"/> at the smallest size) without
    /// being cut; cut with "…" at the smallest size if nothing fits.
    /// </summary>
    public static (List<string> Lines, int Size) Fit(string text, int maxLines, int largest, int smallest, int? maxLinesSmall = null)
    {
        for (var size = largest; size > smallest; size--)
        {
            var lines = Wrap(text, size, maxLines);
            if (!lines.Any(l => l.EndsWith('…')))
            {
                return (lines, size);
            }
        }

        return (Wrap(text, smallest, maxLinesSmall ?? maxLines), smallest);
    }

    /// <summary>Breaks text into at most <paramref name="maxLines"/> lines that fit a key, ending with "…" when cut.</summary>
    public static List<string> Wrap(string text, int fontSize, int maxLines)
    {
        var lines = new List<string>();
        var current = "";
        foreach (var word in text.Split(' ', StringSplitOptions.RemoveEmptyEntries))
        {
            var next = current.Length == 0 ? word : $"{current} {word}";
            if (Measure(next, fontSize) <= TextWidth)
            {
                current = next;
                continue;
            }

            if (current.Length > 0)
            {
                lines.Add(current);
            }

            current = word;
        }

        if (current.Length > 0)
        {
            lines.Add(current);
        }

        var cut = lines.Count > maxLines;
        if (cut)
        {
            lines = lines.Take(maxLines).ToList();
        }

        for (var i = 0; i < lines.Count; i++)
        {
            var last = i == lines.Count - 1;
            if (Measure(lines[i], fontSize) > TextWidth || (last && cut))
            {
                lines[i] = Shorten(lines[i], fontSize);
            }
        }

        return lines;
    }

    /// <summary>
    /// About how wide text is in a semibold UI font (Segoe UI, Helvetica): narrow letters, wide letters
    /// and capitals differ enough on an 80 pixel key to matter.
    /// </summary>
    public static double Measure(string text, int fontSize)
    {
        double em = 0;
        foreach (var ch in text)
        {
            em += ch switch
            {
                'i' or 'l' or 'j' or '.' or ',' or ':' or ';' or '\'' or '!' or '|' => 0.27,
                ' ' or 'f' or 't' or 'r' or 'I' or '(' or ')' => 0.36,
                'm' or 'w' => 0.82,
                'M' or 'W' => 0.9,
                >= 'A' and <= 'Z' => 0.64,
                >= '0' and <= '9' => 0.56,
                '…' => 0.8,
                _ when ch > 0x2000 => 1.0,
                _ => 0.53,
            };
        }

        return em * fontSize;
    }

    private static string Shorten(string line, int fontSize)
    {
        // By what a person sees as one letter, so an emoji is never cut in half.
        var starts = StringInfo.ParseCombiningCharacters(line.TrimEnd('…'));
        var text = line.TrimEnd('…');
        for (var i = starts.Length - 1; i > 0 && Measure(text + "…", fontSize) > TextWidth; i--)
        {
            text = text[..starts[i]];
        }

        return text.TrimEnd() + "…";
    }

    private static void Text(StringBuilder svg, IReadOnlyList<string> lines, double firstBaseline, int fontSize, int lineHeight, string colour, int weight)
    {
        for (var i = 0; i < lines.Count; i++)
        {
            svg.Append(CultureInfo.InvariantCulture, $"<text x=\"{Size / 2}\" y=\"{firstBaseline + (i * lineHeight):0.##}\" text-anchor=\"middle\" font-family=\"{Font}\" font-size=\"{fontSize}\" font-weight=\"{weight}\" fill=\"{colour}\">");
            svg.Append(SecurityElement.Escape(lines[i]));
            svg.Append("</text>");
        }
    }

    private sealed record Colours(string Fill, string Edge, string Icon, string Title, string Sub);
}
