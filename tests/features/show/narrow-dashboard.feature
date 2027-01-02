Feature: The dashboard and its pages in a small window

  @screen @1a/narrow-window-one-row
  Scenario: The top bar stays one row, and gives up the least useful first
    Given every panel is on my dashboard
    And I am live
    And my channel is an Affiliate
    And my numbers on Twitch are:
      | what       | is   |
      | Viewers    | 128  |
      | In chat    | 96   |
      | Followers  | 4812 |
      | Subs       | 97   |
      | Sub points | 110  |
    When I open the dashboard
    And the Activity panel is 340 wide
    Then what no longer fits in a panel's header is in its "…" menu
    And as the dashboard gets narrower, this happens in this order:
      | what                                | then                           |
      | the numbers                         | fold into the first one        |
      | Stream info                         | keeps only its icon            |
      | the ad timer                        | keeps only its icon and time   |
      | the health pill, LIVE               | get smaller                    |
    When the dashboard is as small as it goes
    Then the top bar is one row, with "Panic" last at its right end
    And nothing scrolls sideways
    And every panel's header is one row, all as tall as each other
    When I point at "128 viewers"
    Then the page says:
      | words            |
      | 128 viewers      |
      | 96 in chat       |
      | 4,812 followers  |
      | 97 subs          |
      | 110 sub points   |

  @screen @show/narrow-window-columns
  Scenario: Fewer columns in a narrow window, and my own sizes back in a wide one
    Given the dashboard is 1920 by 1080
    And I am editing the "Landscape" layout as it started
    When I drag the panel "Music" to the right of "OBS"
    And I make the panel "Chat" as narrow as it goes
    And I press "Done"
    And the dashboard is 860 by 900
    Then my dashboard has:
      | left | right    |
      | Chat | OBS      |
      | Chat | Music    |
      | Chat | Activity |
    When the dashboard is 740 by 900
    Then my dashboard has:
      | one column |
      | Chat       |
      | OBS        |
      | Music      |
      | Activity   |
    And "Chat" fills the window
    When the dashboard is 1920 by 1080
    Then my dashboard has:
      | left | middle   | right    |
      | Chat | OBS      | Music    |
      | Chat | Activity | Activity |
    And every panel is as wide as I made it
    When I close the dashboard
    And I open the dashboard
    Then every panel is as wide as I made it

  @screen @54/small-window-larger-text @61/small-studio-larger-text @56/small-windows-and-keyboard
  Scenario Outline: A page of the Studio can be used in a small window, with large text and only the keyboard
    Given I am signed in to Twitch
    And "Weekly build" is on my schedule on "Friday 19:00"
    And Discord is connected
    And the Studio is <size>
    And "Text size" is set to "125%"
    And "Theme" is set to "<look>"
    When I open the <page> page
    Then nothing is cut off
    And "<this>" is below "<that>"
    And the keyboard reaches everything on the page
    And a screen reader can name everything on the page

    Examples:
      | page     | size                | look  | this           | that                  |
      | Schedule | 900 by 640          | Dark  | Tuesday        | Monday                |
      | Discord  | 900 by 640          | Dark  | You went live, in Discord | Who gets pinged |
      | Warnings | as small as it goes | Light | Other messages | Ad breaks             |
      | Warnings | as small as it goes | Dark  | Other messages | Ad breaks             |

  @screen @show/warnings-on-a-small-dashboard
  Scenario Outline: A warning on the smallest dashboard can be used by keyboard
    Given the dashboard is as small as it goes
    And "Text size" is set to "125%"
    And "Theme" is set to "<look>"
    And the source "Mic/Aux" is muted in OBS
    And I am live
    When I open the dashboard
    Then the dashboard says "Your microphone is muted in OBS"
    And nothing is cut off
    And the keyboard reaches everything on the page
    And a screen reader can name everything on the page

    Examples:
      | look  |
      | Light |
      | Dark  |
