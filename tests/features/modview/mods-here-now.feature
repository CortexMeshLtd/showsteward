Feature: Seeing which moderators are here

  @screen @83/mod-here-in-top-bar @modview/how-many-mods-here @modview/take-away-from-the-dashboard
  Scenario: The dashboard's top bar says which moderators are here, and takes the mod view away
    Given ModMina is "Trusted" in my mod view
    And ModOtto is "Trusted" in my mod view
    And the dashboard is open
    Then the page doesn't say "mod here"
    When ModMina opens my mod view on a phone
    And ModMina opens my mod view on a computer
    Then the page says "1 mod here"
    When ModOtto opens my mod view
    Then the page says "2 mods here"
    When ModOtto closes my mod view
    And ModMina closes my mod view on her computer
    And 3 minutes pass
    And I press "1 mod on the mod view"
    Then "ModMina" says "Trusted · phone · 3 min"
    And I can press "Mod view settings"
    When I press "Take away" on "ModMina"
    Then I am told "ModMina's access taken away"
    And the page doesn't say "mod here"

  @screen @modview/here-on-the-mod-view-page @modview/a-mods-devices
  Scenario: The Mod view page says who is here, and on which device
    Given ModMina is "Trusted" in my mod view
    And ModMina opened my mod view on a computer
    When I open the Mod view page
    Then "ModMina" says "Here now, on a computer"
    And ModMina's line has the short code of her computer, and her page says the same
    When ModMina opens my mod view on a phone
    And ModMina closes my mod view on her computer
    Then "ModMina" says "Here now, on a phone"

  @core @83/mods-here-as-they-come @modview/coming-and-going-in-activity
  Scenario: Moderators see each other come and go, and so does Activity
    Given ModMina is "Trusted" in my mod view
    And ModOtto is "Trusted" in my mod view
    And ModMina opened my mod view
    When ModOtto opens my mod view on a phone
    And 2 seconds pass
    Then ModMina sees ModOtto in "Mods here now"
    And Activity says "ModOtto opened the mod view on a phone"
    When ModOtto closes my mod view
    And 2 seconds pass
    Then ModMina doesn't see ModOtto in "Mods here now"
    And Activity says "ModOtto closed the mod view on a phone"
