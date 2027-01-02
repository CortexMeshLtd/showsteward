Feature: Get from a widget to its HTML

  @screen @looks/where-a-look-comes-from
  Scenario Outline: A widget says where its look comes from
    Given the theme "<theme>" is on stream
    And in the theme "<theme>", "Goal bar" is drawn with "<HTML>"
    When I open the settings of the widget "Goal bar"
    Then "How it looks" says "<words>"

    Examples:
      | theme      | HTML                        | words                                                               |
      | Marquee    | the built-in HTML           | From your theme, Marquee, which is built in.                        |
      | My Marquee | the built-in HTML           | From your theme, My Marquee, with the built-in HTML.                |
      | My Marquee | my own HTML                 | From your theme, My Marquee, which has its own HTML for goal bars.  |
      | My Marquee | HTML for just this goal bar | From your theme, My Marquee, which has HTML just for this goal bar. |

  @screen @86/edit-from-widget-page @looks/from-widget-to-its-theme
  Scenario: From a goal bar to its look, and to a copy of the theme for its HTML
    Given the theme "Marquee" is on stream
    And I have the widget "Goal bar", with:
      | what   | is          |
      | Name   | Nether fund |
      | So far | £35         |
      | Target | £100        |
    When I open the settings of the widget "Goal bar"
    And I press "Edit its look in Marquee"
    Then the theme "Marquee" opens at "Goal bar"
    And the page has the colours and text that every widget shares
    When I press "This part"
    Then the preview shows "Nether fund, £35 of £100"
    When I press "Edit the HTML"
    Then I am asked "Make Marquee your own"
    And "Name" has the words "My Marquee"
    And "Put it on my stream with the change" is on

  @core @looks/copy-leaves-stream-alone @looks/copy-gives-way-to-newer-choice
  Scenario: The copy I make for my HTML never takes the place of a theme I chose since
    Given the theme "Marquee" is on stream
    And "Put it on my stream with the change" is on
    When I copy the theme "Marquee" as "My Marquee"
    Then in the theme "My Marquee", "Goal bar" is drawn with "the built-in HTML"
    And the theme "Marquee" is on stream
    When I put the theme "Neon" on stream
    And I change the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And I save the theme "My Marquee"
    Then in the theme "My Marquee", "Goal bar" is drawn with "a red bar"
    And the theme "Neon" is on stream

  @core @looks/first-html-puts-copy-on-stream
  Scenario: The first HTML I save in a copy puts the copy on stream
    Given the theme "Marquee" is on stream
    And "Put it on my stream with the change" is on
    When I copy the theme "Marquee" as "My Marquee"
    Then the theme "Marquee" is on stream
    When I change the HTML of "Goal bar" in "My Marquee" to "a red bar"
    And I save the theme "My Marquee"
    Then the theme "My Marquee" is on stream
    And on stream, "Goal bar" is drawn with "a red bar"

  @screen @9d/choose-neon-theme
  Scenario: Put another theme on stream
    Given the theme "Marquee" is on stream
    And my overlay is open in OBS
    And I have the widget "Chat"
    And I am on the Themes page
    When I press "Use on stream" on "Neon"
    Then I am told "Neon is on your stream"
    And only "Neon" is marked as on stream
    And on stream, "Chat" is drawn with "Neon's HTML"

  @screen @looks/first-save-goes-on-stream
  Scenario: My own HTML in a copy of a theme goes on stream with its first save
    Given the theme "Neon" is on stream
    And my overlay is open in OBS
    And I have the widget "Goal bar"
    When I open the theme "Neon"
    And I choose "Widgets"
    And I press "Edit the HTML"
    Then I am asked "Make Neon your own"
    And "Name" has the words "My Neon"
    And "Put it on my stream with the change" is on
    When I press "Make the copy"
    And I change the HTML of "Goal bar" in "My Neon" to "a red bar"
    And I press "Save"
    Then I am told "Saved. My Neon is now on your stream."
    And on stream, "Goal bar" is drawn with "a red bar"

  @screen @86/small-and-portrait
  Scenario Outline: The preview stays beside or over what I am changing
    Given my theme "My Marquee" has my own HTML for "Goal bar"
    And the HTML of "Goal bar" is open in the theme "My Marquee"
    When the Studio is <size>
    And I open "<page>"
    Then the preview is "<where>"

    Examples:
      | size                  | page     | where                       |
      | 1366 by 768           | Look     | beside the settings         |
      | 1366 by 768           | HTML     | beside the code             |
      | 1366 by 768           | Versions | beside the list of versions |
      | on a portrait monitor | Look     | over the settings           |
      | on a portrait monitor | HTML     | over the code               |
      | on a portrait monitor | Versions | in view                     |
      | as small as it goes   | Look     | over the settings           |
      | as small as it goes   | HTML     | in view first               |
      | as small as it goes   | Versions | in view                     |

  @screen @86/chat-looks-small-and-portrait @86/import-small-and-portrait @86/information-small-and-portrait @86/cards-small-and-portrait
  Scenario Outline: Every page about HTML fits in every size of window
    Given my theme "My Marquee" has my own HTML for "every widget"
    When I open the Studio
    Then these pages fit in every size of window:
      | page   |
      | <page> |

    Examples:
      | page                      |
      | The HTML of Goal bar      |
      | The HTML of Chat          |
      | The HTML of Event list    |
      | The HTML of Now playing   |
      | The HTML of End credits   |
      | The HTML of Prediction    |
      | The HTML of Giveaway card |
      | The HTML of Heist card    |
      | The HTML of Image         |
      | The HTML of Sounds        |
      | The HTML of Wheel         |
      | The HTML of Emote wall    |
      | The HTML of Sound alert   |
      | The versions of Chat      |
      | Look closer at Goal bar   |
      | Sounds' Settings          |

  @screen @looks/parts-take-turns
  Scenario: In the smallest window the parts of the page take turns
    Given my theme "My Marquee" has my own HTML for "Goal bar"
    When the Studio is as small as it goes
    And I open the HTML of "Goal bar" in "My Marquee"
    And I press "Code"
    Then only "Code" is in view
    When I press "Values and checks"
    Then only "Values and checks" is in view
    When I press "Preview"
    Then only "Preview" is in view
