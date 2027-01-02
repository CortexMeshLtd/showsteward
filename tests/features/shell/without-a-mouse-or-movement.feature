Feature: Without a mouse, with a screen reader, without movement

  @screen @93/every-page-both-themes @93/tab-through-every-page
  Scenario Outline: Every page can be read, named and reached: <pages>
    When I go through every page <pages>
    Then a screen reader can name everything on the page
    And the page's headings are in order
    And all the words on the page are easy to read
    And everything on the page is large enough to press
    And the keyboard reaches everything on the page
    And I can see where the keyboard is
    And the keyboard is never stuck

    Examples:
      | pages                               |
      | of "the dashboard"                  |
      | of "setup"                          |
      | in the menu under "Home"            |
      | in the menu under "Alerts and chat" |
      | below "Alerts and chat"             |
      | in the menu under "Sound"           |
      | below "Sound"                       |
      | in the menu under "Viewers and games" |
      | below "Viewers and games"           |
      | in the menu under "Your show"       |
      | below "Your show"                   |
      | in the menu under "Safety"          |
      | below "Safety"                      |
      | in the menu under "Look"            |
      | below "Look"                        |
      | in the menu under "Connections"     |
      | below "Connections"                 |
      | in the menu under "App"             |
      | below "App"                         |

  @screen @shell/every-page-in-the-light
  Scenario Outline: And read in the light theme: <pages>
    Given "Theme" is set to "Light"
    When I go through every page of "<pages>"
    Then all the words on the page are easy to read

    Examples:
      | pages             |
      | Alerts and chat   |
      | Sound             |
      | Viewers and games |
      | Your show         |
      | Safety            |
      | Look              |
      | Connections       |
      | App               |
      | the dashboard     |
      | setup             |

  @screen @93/largest-text-smallest-window
  Scenario: The largest text in the smallest window
    Given "Text size" is set to "130%"
    And the Studio is 800 by 520
    When I open each page of the menu
    Then nothing is cut off
    And everything on the page can be scrolled to

  @screen @93/reduce-motion-keeps-still
  Scenario Outline: Nothing moves by itself: <pages>
    Given the animations of Windows are "on"
    And "Reduce motion" is set to "On"
    When I go through every page of "<pages>"
    Then nothing slides, spins or pulses

    Examples:
      | pages             |
      | Alerts and chat   |
      | Sound             |
      | Viewers and games |
      | Your show         |
      | Safety            |
      | Look              |
      | Connections       |
      | App               |
      | the dashboard     |
      | setup             |

  @screen @shell/menus-keep-still
  Scenario: Nor does a menu or a drawer that I open
    Given the animations of Windows are "on"
    And "Reduce motion" is set to "On"
    When I open menus and drawers in every window
    Then nothing slides, spins or pulses

  @screen @shell/animation-moves-when-played
  Scenario: An animation moves only once I play it
    Given the animations of Windows are "on"
    And "Reduce motion" is set to "On"
    And "!hype" plays the animation "Hype burst"
    And I have the command "!hype" open
    When I press "Change"
    And I point at "Confetti burst"
    Then "Confetti burst" stays still
    When I press the key "Esc"
    And I open the folder of "Confetti burst" on the Animations page
    And I press "Confetti burst"
    And I press "Play"
    Then "Confetti burst" moves

  @by-hand @to-build @93/a-real-screen-reader
  Scenario: With a real screen reader
    Given Narrator or NVDA is on, and I don't look at the screen
    When I add a command, send a chat message, and send a test alert and stop it
    Then what is read out is enough to do each of them

  @by-hand @to-build @93/a-game-and-obs-together
  Scenario: With a demanding game
    Given I am recording in OBS with a demanding game running and the dashboard open
    When I send ten test alerts, two of them effects that fill the screen
    Then the frames OBS has missed and skipped go up no faster than before the alerts
