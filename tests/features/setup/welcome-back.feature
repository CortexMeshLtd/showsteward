Feature: Coming back to setup I left half way, and running it again

  @screen @45/window-opens-again-where @45/welcome-back @setup/start-again-keeps-connections
  Scenario: Welcome back says what I have set up, and lets me start again
    Given I am signed in to Twitch as "comedymonkey"
    And 3 scenes in OBS have ShowSteward's sources
    And my overlay is open in OBS
    And the theme "Neon" is on stream
    And 3 of the 7 steps of setup are done
    And there is no other app to bring settings from
    When ShowSteward restarts
    And its window opens
    Then setup is at "Welcome back"
    And these say:
      | what   | says                                    |
      | Twitch | Signed in as comedymonkey               |
      | OBS    | Connected · sources added to 3 scenes   |
      | Theme  | Neon                                    |
    And I can press:
      | button               |
      | Continue with Alerts |
      | Finish later         |
      | Start again          |
    When I press "Start again"
    Then I am told "Setup starts again from the beginning. Your connections are kept."
    And setup is at "What would you like on your stream?"
    And I am signed in to Twitch as "comedymonkey"

  @screen @setup/finish-is-not-a-step @setup/time-left @setup/only-one-step-left @setup/start-again-after-everything
  Scenario Outline: It counts the real steps, and how long the rest takes
    Given "Donations" <is> in my menu
    And these steps of setup are left: "<left>"
    When I open "Welcome back"
    Then the page says "<words>"
    And I can press "<button>"
    And the time left is "<time>"

    Examples:
      | is    | left                                    | words                                                                        | button                 | time            |
      | isn't | Alerts, Commands, Chat, Music           | Setup is 3 of 7 steps done. Everything you set up last time has been kept.   | Continue with Alerts   | About 2 minutes |
      | is    | Alerts, Commands, Chat, Music, Donations | Setup is 3 of 8 steps done. Everything you set up last time has been kept.  | Continue with Alerts   | About 3 minutes |
      | isn't | Twitch, OBS                             | Setup is 5 of 7 steps done. Everything you set up last time has been kept.   | Continue with Twitch   | About 2 minutes |
      | isn't | Alerts, Commands                        | Setup is 5 of 7 steps done. Everything you set up last time has been kept.   | Continue with Alerts   | About 1 minute  |
      | isn't | Commands                                | Setup is 6 of 7 steps done. Everything you set up last time has been kept.   | Continue with Commands | not shown       |
      | isn't | none                                    | You have been through every step. Everything you set up has been kept.        | Continue with Finish   | not shown       |

  @screen @setup/obs-as-it-is-now
  Scenario Outline: The OBS row says how OBS is now, not how it was
    Given I have done the OBS step
    And OBS is like this: "<now>"
    When I open "Welcome back"
    Then "OBS" says "<words>"

    Examples:
      | now                                                               | words                                                              |
      | 3 scenes have both of ShowSteward's sources, and they are running | Connected · sources added to 3 scenes                              |
      | no scene has ShowSteward's sources                                | Connected · not added to any scene yet                             |
      | the overlay is in OBS but its page isn't running                  | Connected · ShowSteward Overlay is in OBS, but it is not answering |
      | I deleted ShowSteward Music from OBS                              | Connected · ShowSteward Music is not in OBS                        |
      | OBS is closed                                                     | OBS is not open just now                                           |

  @core @setup/half-done-is-still-half-done @setup/done-step-stays-done @setup/again-keeps-everything-connected @setup/start-again-keeps-what-i-chose
  Scenario: Setup knows where I was, and running it again keeps everything
    Given I have just installed ShowSteward
    And OBS is connected
    When I sign in to Twitch as "comedymonkey"
    And I finish the Twitch and OBS steps
    And 1 day passes
    And ShowSteward restarts
    Then the steps of setup are:
      | step   | is       |
      | Twitch | done     |
      | OBS    | done     |
      | Theme  | the next |
    When I skip the Twitch step
    Then the Twitch step is done
    When I choose the look "Neon" in setup
    And I answer "Yes, keep it clean" to "Is your stream family friendly?"
    And I finish setup
    And I start setup again
    Then setup is finished
    And I am signed in to Twitch as "comedymonkey"
    And OBS is connected
    And the theme "Neon" is on stream
    And "Family friendly" is on

  @screen @45/run-setup-again @setup/again-left-half-way
  Scenario Outline: Run setup again opens in the dashboard window, and I can leave it half way
    Given setup is finished
    And <window> is open
    And I am on the General page
    When I press "Run setup again"
    Then setup is at "Welcome back"
    When I press "Start again"
    And ShowSteward restarts
    Then the dashboard is open
    And the dashboard has no "Setup isn't finished"

    Examples:
      | window            |
      | the dashboard     |
      | the compact strip |

  @screen @setup/again-shows-what-is-set-now
  Scenario Outline: The steps show what is set now, not what a new copy starts with
    Given setup <is> finished
    And I have done the Commands and Chat steps
    And I added the pack "Command reactions"
    And I answered "No, leave chat as it is" to "Is your stream family friendly?"
    When I open "Welcome back"
    And I press "Start again"
    And I come to "Add some chat commands" in setup
    Then no pack is on
    When I press "Continue"
    Then "No, leave chat as it is" is chosen

    Examples:
      | is    |
      | is    |
      | isn't |

  @screen @45/background-service-stops @setup/background-service-back @47/background-service-away @setup/carry-on-after-waiting
  Scenario: ShowSteward's background service stops in the middle of setup
    Given setup is at "Add some chat commands"
    And I typed "discord.gg/cosy" in "Discord invite"
    When ShowSteward doesn't answer the page
    Then the page says "Waiting for ShowSteward's background service. What you picked is kept."
    And the page says "The background service is not answering"
    And setup is at "Add some chat commands"
    And I can't press "Add 9 commands"
    When ShowSteward answers the page again
    Then the page doesn't say "The background service is not answering"
    And setup is at "Add some chat commands"
    And "Useful replies" is chosen
    And "Discord invite" has the words "discord.gg/cosy"
    And I can press "Add 9 commands"

  @screen @47/small-window-and-keyboard
  Scenario Outline: Setup's pages fit the smallest window
    Given setup is as small as it goes
    When I come to "<page>" in setup
    Then "<button>" is in view
    And nothing is cut off

    Examples:
      | page                   | button         |
      | Choose a look          | Continue       |
      | Choose your alerts     | Continue       |
      | Add some chat commands | Add 9 commands |
