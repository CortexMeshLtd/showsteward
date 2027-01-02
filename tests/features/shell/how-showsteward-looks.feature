Feature: How ShowSteward looks on my screen

  @screen @9u/light-and-match-windows
  Scenario Outline: The Studio follows the theme I choose, and Windows when I say so
    Given Windows is set to "<windows>"
    And "Theme" is set to "<before>"
    When I choose "<theme>" for "Theme"
    Then the Studio is "<looks>"
    When Windows changes to "<windows later>"
    Then the Studio is "<looks later>"

    Examples:
      | windows | before | theme         | looks | windows later | looks later |
      | dark    | Dark   | Light         | light | light         | light       |
      | light   | Light  | Dark          | dark  | dark          | dark        |
      | dark    | Light  | Dark          | dark  | light         | dark        |
      | light   | Dark   | Match Windows | light | dark          | dark        |
      | dark    | Light  | Match Windows | dark  | light         | light       |

  @core @9u/kept-after-restart
  Scenario: How ShowSteward looks and speaks is kept, and never reaches my stream
    Given I have the widget "Text", with:
      | what | is               |
      | Text | Favourite colour |
    And my overlay is open in OBS
    When I change my settings to:
      | setting                | is                      |
      | Theme                  | Light                   |
      | Accent colour          | Violet                  |
      | Text size              | 130%                    |
      | Language               | English (United States) |
      | Clock                  | 12-hour                 |
      | Try new features early | on                      |
    Then nothing is sent to my overlay
    And on stream, "Text" says "Favourite colour"
    When ShowSteward restarts
    Then my settings are:
      | setting                | is                      |
      | Theme                  | Light                   |
      | Accent colour          | Violet                  |
      | Text size              | 130%                    |
      | Language               | English (United States) |
      | Clock                  | 12-hour                 |
      | Try new features early | on                      |

  @screen @9u/density-and-text-size
  Scenario: I make rows, chat and words larger or smaller, and see it in the preview
    Given my settings are:
      | setting        | is          |
      | Density        | Comfortable |
      | Chat text size | Same        |
    When I open the Appearance page
    And I set "Chat text size" to "Larger"
    Then only the chat in the preview is larger than before
    When I set "Chat text size" to "Largest"
    Then only the chat in the preview is larger than before
    When I set "Density" to "Compact"
    Then the rows and buttons are smaller on the page and in the preview
    And "Chat text size" is set to "Largest"
    When I set "Text size" to "115%"
    And I go to another page and come back
    Then "Text size" is set to "115%"

  @journey @shell/text-size-in-every-window
  Scenario: Text size changes every word in every window
    Given the Studio is 3840 by 2160
    And the dashboard is 1280 by 720
    And Kettle_Kat said "hello" in chat
    And I am on the Appearance page
    When I choose "Automatic" for "Text size"
    Then every word in the Studio is at 125%
    And every word in the dashboard is at 100%
    When I set "Text size" to "120%"
    Then every word in the Studio is at 120%
    And every word in the dashboard is at 120%
    When I set "Text size" to "80%"
    Then every word in the Studio is at 80%
    And every word in the dashboard is at 80%

  @screen @9u/accent-and-motion
  Scenario Outline: The accent colour is used for what matters in both themes, and can be read in the light one
    Given I have the widget "Event list"
    And "Theme" is set to "Dark"
    When I choose "<colour>" for "Accent colour"
    Then the main buttons, what is chosen and the live colour are "<colour>"
    When I choose "Light" for "Theme"
    Then the main buttons, what is chosen and the live colour are "<colour>"
    When I open the Overlay layouts page
    And I choose "Event list"
    Then "Event list" is easy to read

    Examples:
      | colour       |
      | Marquee pink |
      | Cyan         |
      | Violet       |
      | Green        |
      | Amber        |

  @screen @shell/reduce-motion
  Scenario Outline: Reduce motion decides whether the app slides and fades
    Given the animations of Windows are "<windows>"
    When I choose "<choice>" for "Reduce motion"
    Then panels and messages "<what they do>"

    Examples:
      | windows | choice        | what they do          |
      | on      | On            | appear without moving |
      | off     | On            | appear without moving |
      | off     | Off           | slide and fade        |
      | on      | Match Windows | slide and fade        |
      | off     | Match Windows | appear without moving |

  @screen @shell/colour-names-beside-dots
  Scenario: The colour of a dot can be written beside it
    Given my overlay is open in OBS
    And I was signed out of Twitch
    When I turn on "Show colour names with status dots"
    And I open the dashboard
    And I press the pill at the top
    Then beside the dots of the list "Connections" it says:
      | what   | says  |
      | Twitch | Amber |
      | OBS    | Green |

  @screen @shell/look-by-arrow-keys
  Scenario: The arrow keys move between the choices
    Given my settings are:
      | setting       | is           |
      | Theme         | Dark         |
      | Accent colour | Marquee pink |
      | Density       | Comfortable  |
    When I open the Appearance page
    And I go to "Dark" with the keyboard
    And I press the key "Right"
    Then "Light" is chosen
    When I go to "Marquee pink" with the keyboard
    And I press the key "Right"
    Then "Cyan" is chosen
    When I go to "Comfortable" with the keyboard
    And I press the key "Right"
    Then "Compact" is chosen

  @screen @shell/one-bad-choice-spares-the-rest
  Scenario: One choice that can't be read doesn't throw the others away
    Given my settings are:
      | setting       | is            |
      | Theme         | Light         |
      | Density       | Compact       |
    And my accent colour can't be read
    When I open the Studio
    Then the Studio is "light"
    When I open the Appearance page
    Then my settings are:
      | setting       | is           |
      | Theme         | Light        |
      | Density       | Compact      |
      | Accent colour | Marquee pink |
