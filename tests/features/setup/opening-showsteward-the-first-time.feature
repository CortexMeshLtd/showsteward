Feature: Opening ShowSteward for the first time, and leaving setup for later

  @screen @45/opens-on-welcome @setup/welcome-says-what-to-expect @45/skip-setup @setup/never-found-obs-said-once
  Scenario: The first thing I see is a welcome, and I can skip it
    Given I have just installed ShowSteward
    When I start ShowSteward
    Then setup is at "Welcome to ShowSteward"
    And I have not seen the dashboard, its first tips or What's new
    And the page says:
      | words                                                       |
      | About five minutes                                          |
      | All of it is free                                           |
      | Skip any step and come back later                           |
      | Nothing is changed on Twitch or in OBS until you say so.    |
    And I can press:
      | button             |
      | Set up ShowSteward |
      | Restore a backup   |
      | Skip setup for now |
    When I press "Skip setup for now"
    Then the dashboard opens
    And the dashboard says "Setup isn't finished"
    And the dashboard says "0 of 7 steps done. It takes about five minutes."
    And the first tips show
    And the OBS panel says "Open OBS and ShowSteward will find it."
    And the dashboard has no "ShowSteward can't find OBS"

  @screen @45/slow-background-service @setup/late-start-opens-setup @setup/never-opens-over-my-dashboard
  Scenario Outline: A busy PC doesn't leave me looking at nothing, and setup never opens over what I am doing
    Given I have just installed ShowSteward
    And ShowSteward is slow to answer the page
    When its window opens
    Then nothing is in it yet
    When 2 seconds pass
    Then the dashboard is in it
    When I do this on the dashboard: "<do>"
    And ShowSteward answers the page again
    Then <window> is in it
    When ShowSteward doesn't answer the page
    And ShowSteward answers the page again
    Then <window> is in it

    Examples:
      | do              | window        |
      | nothing         | setup         |
      | press a button  | the dashboard |
      | type something  | the dashboard |

  @screen @45/started-compact @setup/strip-to-dashboard-with-banner
  Scenario: The compact strip stays a strip
    Given setup isn't finished
    And I closed ShowSteward as the compact strip
    When I start ShowSteward
    Then the compact strip is open
    And setup isn't open
    When I press "Back to full dashboard"
    Then the dashboard says "Setup isn't finished"

  @screen @setup/continue-from-the-banner @setup/put-off-opens-dashboard @setup/banner-close-not-saved @setup/banner-closed-for-good @setup/panels-after-the-banner
  Scenario: The banner waits until I close it for good
    Given I put setup off with 3 of the 7 steps done
    And I am not signed in to Twitch
    When I open the dashboard
    And I press "Continue setup"
    Then setup is at "Welcome back"
    When I press "Finish later"
    And ShowSteward restarts
    Then the dashboard says "Setup isn't finished"
    When my disk is full
    And I press "Close, and don't ask again"
    Then I am told "Not saved: your disk is full"
    When my disk has room again
    And ShowSteward restarts
    Then the dashboard has no "Setup isn't finished"
    When I press "Connect Twitch" on "Chat"
    Then the Twitch page opens

  @screen @45/empty-panels-lead-on
  Scenario Outline: An empty panel opens the step that fills it
    Given I put setup off with 0 of the 7 steps done
    And I am not signed in to Twitch
    And OBS is closed
    When I open the dashboard
    And I press "<button>" on "<panel>"
    Then setup is at "<step>"

    Examples:
      | panel | button          | step                        |
      | Chat  | Connect Twitch  | Connect your Twitch channel |
      | OBS   | Help me connect | Connect OBS                 |
      | Music | Add music       | Where is your music?        |

  @screen @setup/obs-closed-card-once-known
  Scenario Outline: Once OBS has been connected, closing it is worth a card
    Given <how setup is>
    And OBS is connected
    When I open the dashboard
    And OBS closes
    And 5 seconds pass
    Then the dashboard says "ShowSteward can't find OBS"

    Examples:
      | how setup is                               |
      | setup is finished                          |
      | I put setup off with 2 of the 7 steps done |

  @core @setup/skipped-setup-has-the-same-menu @setup/skipping-changes-nothing @setup/finished-whatever-was-skipped
  Scenario: Skipping every step changes nothing of mine, and finished stays finished
    Given I have just installed ShowSteward
    And I am signed in to Twitch
    And OBS is connected
    When I press "Skip setup for now"
    Then my menu has 20 pages
    When I skip every step of setup
    Then my menu has 20 pages
    And nothing is sent to Twitch
    And nothing changes in OBS
    When I press "Open the dashboard"
    And ShowSteward restarts
    Then setup is finished
    And the steps of setup are:
      | step     | is               |
      | Twitch   | can be done later |
      | OBS      | can be done later |
      | Theme    | can be done later |
      | Alerts   | can be done later |
      | Commands | can be done later |
      | Chat     | can be done later |
      | Music    | can be done later |

  @core @setup/older-copy-counts-as-set-up @setup/new-step-asks-nobody-again
  Scenario Outline: A copy I already use is never sent through setup
    Given my set-up is from before "<what>"
    When I start ShowSteward
    Then setup is finished
    And everything of mine is as it was

    Examples:
      | what                             |
      | setup was there                  |
      | the last step of setup was added |
