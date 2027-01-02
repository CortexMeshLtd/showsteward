Feature: When Twitch or OBS drops out

  @core @2/obs-connects @2/scene-menu-both-ways @2c/cannot-find-obs @shell/open-obs-from-the-card
  Scenario: A test while OBS is closed, then opening OBS and going through my scenes
    Given OBS 33.0.3 is closed, with the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | BRB    | Breaks |
      | Ending | Main   |
    When I send a test follow
    And 10 seconds pass
    Then Activity says "Not shown: no overlay in OBS"
    When I press "Open OBS"
    Then OBS opens
    And OBS is connected
    And I am warned of nothing
    And the scene menu has:
      | scene  |
      | Gaming |
      | BRB    |
      | Ending |
    When I replay the follow alert
    Then viewers see "New follower"
    When I choose "BRB" in the scene menu
    Then the scene on air is "BRB"
    When I switch to the scene "Gaming"
    Then "Gaming" is chosen in the scene menu

  @screen @2c/obs-card-folds @shell/details-of-the-small-card @shell/obs-closed-card @shell/card-gone-until-it-changes
  Scenario: The card about OBS, from closing OBS to putting the card away
    Given I am signed in to Twitch
    And OBS is connected
    When OBS closes
    Then the dashboard says:
      | words                                                             |
      | ShowSteward can't find OBS                                        |
      | ShowSteward will connect by itself as soon as OBS is running.     |
      | Alerts wait in the queue                                          |
    And what still works is "Chat, Commands, Moderation"
    And I can press:
      | button                          |
      | Open OBS                        |
      | OBS is open but still not found |
    When I press "Not now"
    Then "ShowSteward can't find OBS" is folded into one row
    And I can press:
      | button   |
      | Open OBS |
      | Details  |
      | Not now  |
    When I press "Details"
    Then what still works is "Chat, Commands, Moderation"
    And the dashboard says "obs-websocket at 127.0.0.1:4455 · not-running"
    When I press "Not now"
    Then the dashboard doesn't say "ShowSteward can't find OBS"
    When OBS opens
    And 5 seconds pass
    And OBS closes
    Then the dashboard says "ShowSteward can't find OBS"

  @screen @shell/card-folds-by-itself @shell/only-what-really-works
  Scenario: Left alone, the card makes itself small, and never says something works that doesn't
    Given Twitch can't be reached
    And OBS is connected
    When OBS closes
    Then the dashboard says "ShowSteward can't find OBS"
    And "ShowSteward can't find OBS" doesn't say "Chat"
    And "ShowSteward can't find OBS" doesn't say "Commands"
    And "ShowSteward can't find OBS" doesn't say "Moderation"
    When 10 seconds pass
    Then "ShowSteward can't find OBS" is folded into one row

  # The Core behind the page has to count the tries as the real one does.
  @screen @shell/one-quick-drop-is-no-news
  Scenario: Twitch drops out, and only what lasts is said
    Given I am signed in to Twitch
    And I have the dashboard open
    When the connection to Twitch is lost, and 1 try doesn't get it back
    Then the dashboard doesn't say "ShowSteward can't reach Twitch right now"
    When Twitch answers again
    Then Twitch is connected
    And the dashboard doesn't say "ShowSteward can't reach Twitch right now"
    When the connection to Twitch is lost, and 2 tries don't get it back
    Then the dashboard says "ShowSteward can't reach Twitch right now"

  @screen @shell/twitch-countdown
  Scenario: Until ShowSteward tries Twitch again
    Given my connections are:
      | what   | is                                   |
      | Twitch | not reached, next try in 12 seconds  |
    When I open the dashboard
    Then the dashboard says:
      | words                                                                    |
      | Trying again by itself in 12s                                            |
      | Your stream itself is not affected: OBS sends that directly.             |
    When 3 seconds pass
    Then the dashboard says "Trying again by itself in 9s"
    When Twitch answers again
    Then the dashboard doesn't say "ShowSteward can't reach Twitch right now"

  @core @shell/try-twitch-now
  Scenario: Not waiting for the countdown
    Given Twitch can't be reached
    When Twitch is there again, before ShowSteward tries it
    And I press "Try now"
    Then Twitch is connected at once

  @core @shell/sign-in-ended-by-twitch
  Scenario Outline: My sign-in ends on Twitch: <what I do there>
    Given I am signed in to Twitch
    And I have the command "!hello"
    And I have the layout "Main"
    And the raid alert is off
    When I press "<what I do there>" on Twitch's website
    And <what comes next>
    Then I am not signed in to Twitch
    And the command "!hello" is as I left it
    And the layout "Main" is as I left it
    And the raid alert is off

    Examples:
      | what I do there | what comes next      |
      | Change password | 1 hour passes        |
      | Disconnect      | ShowSteward restarts |

  @screen @shell/bot-sign-in-again-card
  Scenario: The cards to sign in again, first the bot's and then mine
    Given my connections are:
      | what           | is                   |
      | my bot account | signed out by Twitch |
    When I open the dashboard
    Then the dashboard says:
      | words                                                                                                                      |
      | Until then, automatic chat messages come from your own account. Your alerts, commands and layouts are all still here.       |
    And what still works is "Twitch alerts, Chat, Overlays, OBS, Twitch charity"
    And I can press "Sign in to the bot account"
    When Twitch ends ShowSteward's sign-in
    Then the dashboard says "Twitch needs you to sign in again"
    And what still works is "Overlays, OBS"
    And I can press "Sign in to Twitch"
    When I press "Details" on "Twitch needs you to sign in again"
    Then the dashboard says "How it works"

  @screen @shell/put-away-stays-away
  Scenario: A card I put away stays away while its own trouble lasts
    Given my connections are:
      | what           | is                   |
      | my bot account | signed out by Twitch |
    When I open the dashboard
    And I press "Not now" on "Your bot account needs you to sign in again"
    And I press "Not now" on "Your bot account needs you to sign in again"
    Then the page has no "Sign in to the bot account"
    When Twitch ends ShowSteward's sign-in
    Then the dashboard says "Twitch needs you to sign in again"
    When I connect Twitch
    Then the dashboard doesn't say "Twitch needs you to sign in again"
    And the page has no "Sign in to the bot account"

  @by-hand @to-build @2c/network-off-countdown @2c/disconnected-on-twitch-site
  Scenario: Losing my real Twitch account, by the network and on Twitch's own website
    Given I am signed in with my real Twitch account
    When I turn my network off for a minute
    Then a card says "ShowSteward can't reach Twitch right now", with "Try now" and a countdown
    When I turn my network on again
    Then the card goes by itself
    When I disconnect ShowSteward under Settings, Connections on twitch.tv
    And I quit ShowSteward and start it again
    Then a card says "Twitch needs you to sign in again"
