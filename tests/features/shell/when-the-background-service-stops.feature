Feature: When ShowSteward's background service stops

  @core @34/core-ended-starts-again @shell/service-keeps-stopping @shell/try-service-again
  Scenario: It starts again by itself, until it keeps stopping
    Given I have the command "!hello", with:
      | what          | is    |
      | Reply in chat | Hello |
    And the counter "Deaths" is at 4
    And I have the dashboard open
    When ShowSteward's background service stops 3 times in 10 minutes
    Then the background service starts again
    And ShowSteward's tray icon is running
    And the command "!hello" is as I left it
    And the counter "Deaths" is at 4
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays
    When ShowSteward's background service stops
    Then I am asked "ShowSteward keeps stopping"
    And the question says "Alerts, commands and overlays are off until it runs"
    And I can answer:
      | answer    |
      | Try again |
      | Not now   |
    When I answer "Try again"
    Then the background service starts again

  @core @shell/frozen-service @shell/sleep-is-not-frozen
  Scenario: It is running but doesn't answer
    Given I have the dashboard open
    When ShowSteward's background service doesn't answer for 19 seconds
    Then the background service isn't started again
    When my PC goes to sleep
    And 10 minutes pass
    And my PC wakes up
    Then the background service isn't started again
    And the dashboard doesn't say "The background service is not answering"
    When ShowSteward's background service doesn't answer for 25 seconds
    Then the background service starts again

  @core @shell/slow-start-is-asked-about
  Scenario: It takes very long to start
    When I start ShowSteward
    And ShowSteward's background service is still starting after 3 minutes
    Then I am asked "ShowSteward is taking a long time to start"
    When I answer "Keep waiting"
    And 3 minutes pass
    Then I am asked "ShowSteward is taking a long time to start"
    And the background service isn't started again
    When I answer "Start it again"
    Then the background service starts again

  @core @shell/frozen-with-no-window
  Scenario: It freezes while every window is closed
    Given ShowSteward has been running for 6 minutes
    And every ShowSteward window is closed
    When ShowSteward's background service doesn't answer for 2 minutes
    Then the background service starts again
    And no other window opens

  @screen @shell/windows-say-service-is-away @shell/list-while-service-is-away @shell/help-without-the-service @shell/window-not-deleted
  Scenario: What the windows say meanwhile
    Given I have the extra window "Chat", with the panels "Chat"
    When I open the dashboard
    And ShowSteward doesn't answer the page
    Then the dashboard says "The background service is not answering"
    When I press the pill at the top
    Then the page says "The background service is not answering, so nothing can be checked. ShowSteward keeps trying."
    When I press "Windows"
    Then I can't press "New window", as "Not connected"
    When I press "Help"
    Then the page says "My alerts don't show in OBS"
    And the page says "I can't make channel point rewards"
    And I can't press "Run the check for me", as "The checks run in ShowSteward's background service, which isn't running."
    When ShowSteward answers the page again
    Then the dashboard doesn't say "The background service is not answering"

  @screen @shell/studio-says-service-is-away
  Scenario: The Studio and an extra window meanwhile
    Given I have the extra window "Chat", with the panels "Chat"
    When I open the window "Chat"
    And I open the Studio
    And ShowSteward doesn't answer the page
    Then the Studio says "The background service is not answering"
    When I open the window "Chat"
    And I press "Edit window"
    And I press "Delete window"
    Then I am told "The window was not deleted"
    When I press "Done"
    Then I am told "Window not saved yet"
    And the extra window "Chat" is as I left it
    When ShowSteward answers the page again
    Then the Studio doesn't say "The background service is not answering"

  @screen @shell/extra-window-opened-while-service-is-away
  Scenario: An extra window I open meanwhile says why it is empty
    Given I have the extra window "Chat", with the panels "Chat"
    And the window "Chat" isn't open
    And I have the dashboard open
    And ShowSteward doesn't answer the page
    When I open the window "Chat"
    Then the page says "The background service is not answering"
    When ShowSteward answers the page again
    Then the page doesn't say "The background service is not answering"
    And the window "Chat" has, in this order:
      | panel |
      | Chat  |

  @core @shell/crashed-window-opens-again @91/its-page-stops
  Scenario Outline: The <window> crashes, <how often> in 10 minutes
    Given I have the extra window "Chat", with the panels "Chat"
    And I have the command "!hello", with:
      | what          | is    |
      | Reply in chat | Hello |
    And I have the dashboard open
    And I have the <window> open
    When the <window> crashes <how often> in 10 minutes
    Then the <window> opens again by itself
    And the extra window "Chat" is as I left it
    And the dashboard is open
    When Kettle_Kat follows me
    And Kettle_Kat says "!hello" in chat
    Then Kettle_Kat's follow alert plays
    And ShowSteward says "Hello" in chat

    Examples:
      | window        | how often |
      | dashboard     | 1 time    |
      | Studio        | 3 times   |
      | window "Chat" | 1 time    |

  @core @shell/window-that-keeps-crashing
  Scenario: The dashboard crashes once too often
    Given I have the dashboard open
    When the dashboard crashes 4 times in 10 minutes
    Then I am asked "The dashboard keeps closing unexpectedly"
    And I can answer:
      | answer        |
      | Open it again |
      | Leave it      |
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays

  @core @shell/hanging-window-is-asked-about
  Scenario Outline: The Studio hangs, maybe with work in it, and <what I do>
    Given I have the Studio open
    When the Studio doesn't answer for 5 seconds
    Then I am asked "The Studio isn't answering"
    And the question says "Anything in it that you haven't saved would be lost"
    When <what I do>
    Then <what happens>
    And I am not asked anything

    Examples:
      | what I do                    | what happens                     |
      | I answer "Wait"              | the Studio is as I left it       |
      | I answer "Open it again"     | the Studio opens again by itself |
      | the Studio answers by itself | the Studio is as I left it       |

  @by-hand @to-build @34/sleep-and-wake @shell/suspended-with-no-window
  Scenario: With a PC that really sleeps, and a service that is really frozen
    Given ShowSteward is running, with its windows open
    When the PC sleeps for a few minutes and I wake it
    Then nothing says the background service stopped, the tray icon is the same one, and Twitch and OBS connect again by themselves
    When I close every window, and the PC sleeps for 10 minutes and I wake it
    Then nothing says the background service stopped, the tray icon is the same one, and Twitch and OBS connect again by themselves
    When ShowSteward has run for more than 5 minutes, and I freeze its background service with "Suspend Process" in Resource Monitor for two minutes
    Then ShowSteward starts again by itself, with the tray icon and no window
