Feature: The overlay's address

  @core @2c/overlay-address-in-use
  Scenario: Another program has the overlay's address while OBS is open
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | BRB    | Breaks |
    And another program has the overlay's address
    When I start ShowSteward
    Then the overlay has another address
    And every ShowSteward source in OBS has the overlay's address
    When I send a test follow
    Then viewers see "New follower"

  @core @shell/fix-the-moved-address
  Scenario: Another program has the overlay's address while OBS is closed
    Given my overlay is open in OBS
    And OBS is closed
    And another program has the overlay's address
    When I start ShowSteward
    And I press "Fix it"
    Then OBS opens
    And every ShowSteward source in OBS has the overlay's address

  @screen @shell/moved-address-is-said
  Scenario: What I am told about it, before and after OBS opens
    Given my overlay is open in OBS
    And OBS is closed
    And another program has the overlay's address
    When I open the dashboard
    Then the dashboard says:
      | words                                                                |
      | Something else is using the address ShowSteward needs                |
      | Until that is fixed, overlays and music will not show in OBS.        |
    And I can press "Fix it"
    When OBS opens
    And 1 second passes
    Then the dashboard says:
      | words                                                                |
      | Something else is using the address ShowSteward needs                |
      | Everything is working, and there is nothing for you to do.           |
    And the page has no "Fix it"

  @screen @shell/moved-address-names-what-works
  Scenario: The card never says something works that doesn't
    Given I am not signed in to Twitch
    And OBS is closed
    And another program has the overlay's address
    When I open the dashboard
    Then "Something else is using the address ShowSteward needs" doesn't say "Chat"
    And "Something else is using the address ShowSteward needs" doesn't say "Commands"

  @screen @2/overlay-address-and-port @shell/address-that-moved
  Scenario: A layout's own address, once it has moved
    Given another program has the overlay's address
    When I open the layout "Main"
    And I press "Scenes and address…"
    Then the page says that the overlay moved from port 4800 to 4801
    When I press "Copy"
    Then I have copied an address at port 4801

  @screen @shell/address-that-stopped
  Scenario: A layout has no address while the overlay can't be served
    Given no port is left for the overlay
    When I open the layout "Main"
    And I press "Scenes and address…"
    Then the page says "The overlay server is not running"
    And the page has no "Copy"

  @core @shell/address-without-its-key
  Scenario: A browser source of my own with an old address
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming |        |
    And my own browser source "My overlay" shows the layout "Main" in the scene "Gaming"
    When 1 minute passes
    Then Diagnostics says:
      | check   | how it is |
      | Overlay | passes    |
    When I take the key out of the address of "My overlay" in OBS
    And 1 minute passes
    Then the source "My overlay" shows the layout "Main"
    And Diagnostics says:
      | check   | how it is | why |
      | Overlay | warns     | An overlay page has an old address, so it gets no replays, reading aloud or mixer. Copy its address again from the OBS page and paste it there |

  @by-hand @to-build @shell/real-program-on-the-port
  Scenario: With my real OBS
    Given a real program holds the overlay's address, and OBS is closed
    When I start ShowSteward and press "Fix it"
    Then OBS opens, and a test alert shows in it
