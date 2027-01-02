Feature: The icons in the main window's bar

  @screen @1/rail-and-open-studio @1b/choose-the-icons
  Scenario: The bar as it comes, and choosing what is in it
    When I open the dashboard
    Then the bar has:
      | icon                               |
      | Dashboard                          |
      | Music                              |
      | Mixer                              |
      | Choose the icons                   |
      | Open Studio (settings and editors) |
    And "Dashboard" is chosen
    When I press "Choose the icons"
    Then the list "Icons in this bar" has:
      | icon            | ticked | beside it |
      | Music           | yes    |           |
      | Mixer           | yes    |           |
      | Counters        | no     |           |
      | Chatters        | no     |           |
      | Reward requests | no     |           |
      | Stream info     | no     |           |
      | Running order   | no     | When live |
      | Giveaway        | no     | When live |
    When I turn on "Stream info"
    And I turn on "Counters"
    And I turn off "Music"
    Then the bar has:
      | icon                               |
      | Dashboard                          |
      | Mixer                              |
      | Counters                           |
      | Stream info                        |
      | Choose the icons                   |
      | Open Studio (settings and editors) |
    When I press the key "Esc"
    Then "Icons in this bar" closes
    And the keyboard is on "Choose the icons"

  @screen @shell/icons-on-a-full-disk
  Scenario: An icon that couldn't be saved is in the bar all the same, and is saved once there is room
    When I open the dashboard
    And I press "Choose the icons"
    And my disk is full
    And I turn on "Chatters"
    Then I am told "Not saved: your disk is full"
    And I am told "It is kept until you close ShowSteward."
    And the "Chatters" icon is in the bar
    When my disk has room again
    And 1 minute passes
    And ShowSteward restarts
    And I open the dashboard
    Then the "Chatters" icon is in the bar

  @screen @1b/one-panel-at-a-time
  Scenario: One icon's panel at a time, and every way to close it
    Given every icon is in the bar
    When I press the "Counters" icon
    Then the "Counters" icon's panel opens
    When I press the "Chatters" icon
    Then the "Chatters" icon's panel opens
    And the "Counters" icon's panel closes
    And the dashboard is open
    When I press the "Chatters" icon
    Then the "Chatters" icon's panel closes
    And the keyboard is on "Chatters"
    When I press the "Counters" icon
    And I press the key "Esc"
    Then the "Counters" icon's panel closes
    And the keyboard is on "Counters"
    When I press the "Counters" icon
    And I press the empty part of the dashboard
    Then the "Counters" icon's panel closes

  @screen @shell/icon-panels-fit
  Scenario Outline: The panel of <icon> fits the smallest window
    Given every icon is in the bar
    And the dashboard is 640 by 420
    And I am live
    When I press the "<icon>" icon
    Then the "<icon>" icon's panel opens
    And nothing is cut off

    Examples:
      | icon            |
      | Music           |
      | Mixer           |
      | Counters        |
      | Chatters        |
      | Reward requests |
      | Stream info     |
      | Running order   |
      | Giveaway        |

  @core @shell/icons-kept
  Scenario: The icons I chose stay, whatever I do with my set-up
    Given my settings are:
      | setting          | is              |
      | Icons in the bar | Music, Counters |
    And I have the profile "Minecraft"
    When ShowSteward restarts
    And I switch to the profile "Minecraft"
    Then "Icons in the bar" is set to "Music, Counters"
    When I make the backup "Yesterday"
    And I set "Icons in the bar" to "Mixer"
    And I switch to the profile "Main"
    Then "Icons in the bar" is set to "Mixer"
    When I restore the backup "Yesterday"
    Then "Icons in the bar" is set to "Music, Counters"
    When I save my set-up to the file "My set-up"
    And I set "Icons in the bar" to "Mixer"
    And I import the file "My set-up", with:
      | what                          | is |
      | Settings every profile shares | on |
    Then "Icons in the bar" is set to "Music, Counters"
