Feature: The small alert for a sound, in my own HTML

  Background:
    Given the theme "My Marquee" is on stream
    And my theme "My Marquee" has my own HTML for "Sound alert"

  @screen @86/sound-alert-own-look
  Scenario: From the Sounds page to the sound alert's look, and undo going back to the built-in one
    When I open "Sounds' Settings"
    And I press "Edit in My Marquee"
    Then the theme "My Marquee" opens at "Sound alert"
    And the page says "A sound alert has the style of your alerts, so this changes those too."
    When I open the HTML of "Sound alert" in "My Marquee"
    And I press "Back to the built-in one"
    Then the editor has "the built-in HTML"
    When I press "Undo"
    Then the editor has "the HTML I had"

  @screen @86/sound-alert-in-sounds
  Scenario: Every preview of a sound alert has my HTML, in the corner I chose
    Given "Where it shows" is set to "Bottom right"
    And I have these sounds:
      | name  | file              |
      | #bonk | bonk.mp4, a video |
    When I open "Sounds' Settings"
    And I choose "Top left" for "Where it shows"
    Then the preview is drawn with "my own HTML"
    And the preview is "at the top left"
    And "How it looks" says "From your theme, My Marquee, which has its own HTML for sound alerts."
    When I open the sound "#bonk"
    Then the preview is drawn with "my own HTML"
    And the preview is "at the top left"
    When I open the settings of the widget "Sounds"
    And I press "Look closer"
    And I press "Play a video sound"
    Then the preview is drawn with "my own HTML"
    And the preview is "at the top left"
    And the preview shows "#bonk"

  @screen @looks/sound-alert-on-stream
  Scenario Outline: Sounds show their alerts in my HTML, in turn, in the corner I chose
    Given "Where it shows" is set to "<corner>"
    When Kettle_Kat plays the sound "#airhorn"
    Then viewers can hear "#airhorn"
    And on stream, "Sound alert" is drawn with "my own HTML"
    And on stream, "Sound alert" says "Kettle_Kat played #airhorn"
    And on stream, "Sound alert" shows at "<corner>"
    When Rookwood plays the sound "#bonk"
    And the sound "#airhorn" ends
    And 2 seconds pass
    Then on stream, "Sound alert" says "Rookwood played #bonk"
    And on stream, "Sound alert" moves the way my CSS says
    And viewers don't see "Kettle_Kat"

    Examples:
      | corner       |
      | Bottom right |
      | Top left     |

  @core @looks/test-sound-says-you
  Scenario: A sound I test says I played it
    When I test the sound "#airhorn"
    Then on stream, "Sound alert" says "You played #airhorn"
    And on stream, "Sound alert" is drawn with "my own HTML"

  @screen @looks/built-in-theme-built-in-sound-alert
  Scenario: A built-in theme brings the built-in sound alert back
    Given I have these sounds:
      | name  | file              |
      | #bonk | bonk.mp4, a video |
    When I put the theme "Marquee" on stream
    And I open "Sounds' Settings"
    Then the preview is drawn with "the built-in HTML"
    And "How it looks" says "From your theme, Marquee, which is built in."
    When I open the sound "#bonk"
    Then the preview is drawn with "the built-in HTML"
    When I open the settings of the widget "Sounds"
    And I press "Look closer"
    And I press "Play a video sound"
    Then the preview is drawn with "the built-in HTML"
    When Kettle_Kat plays the sound "#bonk"
    Then on stream, "Sound alert" is drawn with "the built-in HTML"

  @screen @looks/sound-never-waits-for-html
  Scenario: A sound never waits for my HTML
    Given the HTML of "Sound alert" isn't ready yet
    When Kettle_Kat plays the sound "#airhorn"
    Then viewers can hear "#airhorn"
    And on stream, "Sound alert" is drawn with "the built-in HTML"
    When the sound "#airhorn" ends
    And 2 seconds pass
    And Rookwood plays the sound "#bonk"
    Then on stream, "Sound alert" is drawn with "my own HTML"
